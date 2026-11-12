'use strict';
module.exports = function createBillingService(ctx) {
    const { fail } = require('../utils/errors');
    const { enqueueInvoice } = ctx.notifications;
    const { reply } = require('../utils/response');
    const { deliver } = ctx.notifications;
    const model = require('../models/billing.model');
    const { pool } = ctx;
    const tx = require('../models/transaction');
    const { audit } = require('./audit.service');
    const { billTotal } = require('./billing-policy.service');
    const { generatePromptPayPayload } = require('../utils/promptpay');
    const { saveBase64File } = require('../utils/uploads');
    async function cancelInvoice(context) {
        const reason = typeof context.input.reason === 'string' ? context.input.reason.trim() : '';
        if (!reason || reason.length > 2000) throw fail('ระบุเหตุผลยกเลิกไม่เกิน 2,000 ตัวอักษร');
        const requests = require('../models/review-request.model');
        await tx(pool, async (db) => {
            await requests.lockInvoiceNotifications(db, context.params.id);
            const bill = (await requests.lockBill(db, context.params.id)).rows[0];
            if (!bill) throw fail('ไม่พบใบแจ้งหนี้', 404);
            if (bill.document_status === 'cancelled') return;
            if (
                bill.payment_status !== 'unpaid' ||
                (await requests.hasAcceptedPayment(db, bill.bill_id)).rowCount
            )
                throw fail('ต้องตรวจสอบรายการชำระเงินหรือสลิปที่ค้างก่อนยกเลิกบิล', 409);
            await requests.cancelBill(db, bill.bill_id, reason);
            await audit(db, context, 'invoice.cancelled', 'bills', bill.bill_id, {}, reason);
        });
        return reply({ message: 'ยกเลิกใบแจ้งหนี้แล้ว แก้มิเตอร์และสร้างบิลรอบเดิมใหม่ได้' }, 200);
    }

    async function sendInvoice(context) {
        const scheduled = context.input.send_mode && context.input.send_mode !== 'now';
        const at = scheduled
            ? new Date(`${context.input.scheduled_date}T${context.input.scheduled_time || '08:00'}:00+07:00`)
            : new Date();
        if (!Number.isFinite(at.getTime()) || (scheduled && at <= new Date()))
            throw fail('วันเวลาส่งต้องอยู่ในอนาคต');
        const queued = await enqueueInvoice(Number(context.params.id), at, context.input.invoice_image_url);
        if (scheduled)
            return reply(
                {
                    message: 'ตั้งเวลาส่งแล้ว',
                    queued: true,
                },
                200,
            );
        const result = await deliver(queued.notification_id);
        return reply(
            {
                message: result.sent ? 'LINE รับคำขอส่งใบแจ้งหนี้แล้ว' : 'ส่งไม่สำเร็จ: ' + result.error,
                sent: result.sent,
            },
            result.sent ? 200 : 502,
        );
    }

    async function sendAllInvoices(context) {
        if (!context.input.billing_month) throw fail('กรุณาเลือกรอบเดือน');
        const bills = (
            await model.findBillsForSendAllInvoices(pool, [context.dormId, context.input.billing_month])
        ).rows;
        const results = [];
        for (const bill of bills) {
            try {
                const n = await enqueueInvoice(bill.bill_id, new Date());
                results.push({
                    bill_id: bill.bill_id,
                    ...(await deliver(n.notification_id)),
                });
            } catch (e) {
                results.push({
                    bill_id: bill.bill_id,
                    sent: false,
                    error: e.message,
                });
            }
        }
        return reply(
            {
                message: `LINE รับคำขอ ${results.filter((r) => r.sent).length}/${results.length} ใบ`,
                results,
                sent_count: results.filter((r) => r.sent).length,
                failed_count: results.filter((r) => !r.sent).length,
                total: results.length,
            },
            200,
        );
    }

    async function createPenaltyPolicy(context) {
        const b = context.input;
        if (
            !['daily', 'weekly', 'monthly'].includes(b.penalty_type) ||
            !Number.isFinite(Number(b.penalty_rate)) ||
            Number(b.penalty_rate) < 0 ||
            !Number.isInteger(Number(b.grace_period_days)) ||
            Number(b.grace_period_days) < 0 ||
            !b.reason?.trim()
        )
            throw fail('กรอกนโยบายค่าปรับและเหตุผลให้ครบ');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(b.effective_from || '')) throw fail('วันที่ไม่ถูกต้อง');
        await tx(pool, async (db) => {
            const p = (
                await model.insertDormPenaltyPoliciesForCreatePenaltyPolicy(db, [
                    context.dormId,
                    b.penalty_type,
                    b.penalty_rate,
                    b.grace_period_days,
                    b.effective_from,
                    context.actor.admin_id,
                    b.reason.trim(),
                ])
            ).rows[0];
            await audit(
                db,
                context,
                'penalty.create',
                'dorm_penalty_policies',
                p.penalty_policy_id,
                p,
                b.reason,
            );
        });
        return reply(
            {
                message: 'บันทึกนโยบายค่าปรับแล้ว ใช้กับใบแจ้งหนี้ที่สร้างใหม่',
            },
            200,
        );
    }

    async function listPenaltyPolicies(context) {
        return reply(
            {
                policies: (await model.findDormPenaltyPoliciesForListPenaltyPolicies(pool, [context.dormId]))
                    .rows,
            },
            200,
        );
    }

    async function listInvoices(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const { billing_month } = context.query;
            let list = [];
            {
                let filterSql = 'r.dorm_id = $1';
                let params = [dormId];
                if (billing_month) {
                    filterSql += ' AND b.billing_month = $2';
                    params.push(billing_month);
                }
                const result = await model.findBillsForListInvoices(pool, params, [filterSql]);
                list = await Promise.all(
                    result.rows.map(async (row) => {
                        const total = await billTotal(pool, row);
                        return {
                            ...row,
                            ...total,
                            promptpay_payload: generatePromptPayPayload(row.promptpay_id, total.total_amount),
                        };
                    }),
                );
            }
            return reply(
                {
                    invoices: list,
                },
                200,
            );
        } catch (err) {
            console.error('List invoices error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงใบแจ้งหนี้',
                },
                500,
            );
        }
    }

    async function getInvoice(context) {
        try {
            const billId = parseInt(context.params.id);
            let billData = null;
            {
                const bRes = await model.findBillsForGetInvoice(pool, [billId]);
                if (bRes.rows.length === 0)
                    return reply(
                        {
                            error: 'ไม่พบใบแจ้งหนี้',
                        },
                        404,
                    );
                billData = bRes.rows[0];
                const itemRes = await model.findBillItemsForGetInvoice(pool, [billId]);
                billData.items = itemRes.rows;
                Object.assign(billData, await require('../models/invoice-metadata.model').get(pool, billId));
            }
            Object.assign(billData, await billTotal(pool, billData));
            billData.promptpay_payload = generatePromptPayPayload(
                billData.promptpay_id,
                billData.total_amount,
            );
            return reply(
                {
                    invoice: billData,
                },
                200,
            );
        } catch (err) {
            console.error('Get invoice error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลใบแจ้งหนี้',
                },
                500,
            );
        }
    }

    async function generateInvoices(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const { billing_month, due_date } = context.input;
            const remarks = await require('../models/settings.model').invoiceRemarks(pool, dormId);
            if (!billing_month) {
                return reply(
                    {
                        error: 'กรุณาระบุรอบเดือนที่ต้องการออกใบแจ้งหนี้',
                    },
                    400,
                );
            }
            const bMonth = /^\d{4}-\d{2}$/.test(billing_month) ? billing_month + '-01' : billing_month;
            const dueDay = await require('../models/settings.model').getDuePolicy(pool, dormId);
            const [year, month] = bMonth.split('-').map(Number);
            const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            const dueDateStr =
                due_date ||
                new Date(Date.UTC(year, month, Math.min(dueDay, lastDay))).toISOString().slice(0, 10);
            let createdCount = 0;
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForGenerateInvoices(client, []);
                    const staysRes = await model.findTenanciesForGenerateInvoices(client, [dormId]);
                    const ratesRes = await model.findDormChargeTypesForGenerateInvoices(client, [
                        dormId,
                        bMonth,
                    ]);
                    const rateMap = {};
                    ratesRes.rows.forEach((r) => {
                        rateMap[r.charge_code] = {
                            id: r.charge_type_id,
                            amount: parseFloat(r.amount || 0),
                        };
                    });
                    for (const stay of staysRes.rows) {
                        const checkBill = await model.findBillsForGenerateInvoices(client, [
                            stay.tenancy_id,
                            bMonth,
                            'cancelled',
                        ]);
                        if (checkBill.rows.length > 0) continue;
                        const rentRes = await model.findTenancyRentPricesForGenerateInvoices(client, [
                            stay.tenancy_id,
                            bMonth,
                        ]);
                        if (!rentRes.rowCount)
                            throw fail(
                                'ยังไม่มีราคาประเภทห้องที่มีผลในวันที่เริ่มเข้าพัก กรุณากำหนดประวัติราคา',
                            );
                        const roomRent = Number(rentRes.rows[0].rent_amount);
                        const elRes = await model.findMeterReadingsForGenerateInvoices(client, [
                            stay.room_id,
                            bMonth,
                        ]);
                        if (!elRes.rows.length)
                            throw new Error(`ห้อง ${stay.room_number} ยังไม่มีมิเตอร์ไฟที่ยืนยันแล้ว`);
                        const elUnits =
                            elRes.rows.length > 0 ? parseFloat(elRes.rows[0].consumption_units || 0) : 0;
                        const elRate = rateMap['electric'] ? rateMap['electric'].amount : 8.0;
                        const elAmount = Math.round(elUnits * elRate * 100) / 100;
                        let wtAmount = 0;
                        let wtReadingId = null;
                        let wtUnits = 0;
                        let wtRate = 20.0;
                        if (stay.water_billing_type === 'flat') {
                            wtAmount = rateMap['water_flat'] ? rateMap['water_flat'].amount : 100.0;
                        } else {
                            const wtRes = await model.findMeterReadingsForGenerateInvoices2(client, [
                                stay.room_id,
                                bMonth,
                            ]);
                            if (!wtRes.rows.length)
                                throw new Error(`ห้อง ${stay.room_number} ยังไม่มีมิเตอร์น้ำที่ยืนยันแล้ว`);
                            wtUnits =
                                wtRes.rows.length > 0 ? parseFloat(wtRes.rows[0].consumption_units || 0) : 0;
                            wtRate = rateMap['water_metered'] ? rateMap['water_metered'].amount : 20.0;
                            wtAmount = Math.round(wtUnits * wtRate * 100) / 100;
                            if (wtRes.rows.length > 0) wtReadingId = wtRes.rows[0].reading_id;
                        }
                        const commonAmount = rateMap['common_fee'] ? rateMap['common_fee'].amount : 0.0;
                        const extraCharges = ratesRes.rows.filter(
                            (r) =>
                                !['electric', 'water_metered', 'water_flat', 'common_fee'].includes(
                                    r.charge_code,
                                ),
                        );
                        if (extraCharges.some((r) => r.calculation_method !== 'flat_monthly'))
                            throw new Error('ค่าใช้จ่ายตามหน่วยเพิ่มเติมยังไม่ได้กำหนดจำนวน');
                        const extraAmount = extraCharges.reduce(
                            (total, r) => total + Number(r.amount || 0),
                            0,
                        );
                        const totalBase =
                            Math.round((roomRent + elAmount + wtAmount + commonAmount + extraAmount) * 100) /
                            100;
                        const bIns = await model.insertBillsForGenerateInvoices(client, [
                            stay.tenancy_id,
                            bMonth,
                            dueDateStr,
                            totalBase,
                        ]);
                        const billId = bIns.rows[0].bill_id;
                        await model.insertBillPenaltyPoliciesForGenerateInvoices(client, [
                            billId,
                            dueDateStr,
                            context.actor.admin_id,
                            dormId,
                        ]);
                        for (const charge of extraCharges)
                            await model.insertBillItemsForGenerateInvoices(client, [
                                billId,
                                charge.charge_type_id,
                                charge.charge_name,
                                charge.amount || 0,
                            ]);
                        await model.insertBillItemsForGenerateInvoices2(client, [billId, roomRent]);
                        await model.insertBillItemsForGenerateInvoices3(client, [
                            billId,
                            rateMap['electric'] ? rateMap['electric'].id : null,
                            elRes.rows.length > 0 ? elRes.rows[0].reading_id : null,
                            elUnits,
                            elRate,
                        ]);
                        await model.insertBillItemsForGenerateInvoices4(client, [
                            billId,
                            stay.water_billing_type === 'flat'
                                ? rateMap['water_flat']
                                    ? rateMap['water_flat'].id
                                    : null
                                : rateMap['water_metered']
                                  ? rateMap['water_metered'].id
                                  : null,
                            wtReadingId,
                            stay.water_billing_type === 'flat' ? 'ค่าน้ำประปา (เหมาจ่าย)' : 'ค่าน้ำประปา',
                            stay.water_billing_type === 'flat' ? 1 : wtUnits,
                            stay.water_billing_type === 'flat' ? wtAmount : wtRate,
                        ]);
                        if (commonAmount > 0) {
                            await model.insertBillItemsForGenerateInvoices5(client, [
                                billId,
                                rateMap['common_fee'] ? rateMap['common_fee'].id : null,
                                commonAmount,
                            ]);
                        }
                        await audit(client, context, 'invoice.remarks', 'bills', billId, {
                            remarks: String(remarks || '').trim(),
                        });
                        createdCount++;
                    }
                    await model.commitTransactionForGenerateInvoices(client, []);
                } catch (err) {
                    await model.rollbackTransactionForGenerateInvoices(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: `สร้างใบแจ้งหนี้รอบเดือน ${bMonth} เรียบร้อยแล้วจำนวน ${createdCount} ใบ`,
                },
                200,
            );
        } catch (err) {
            console.error('Generate invoices error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการสร้างใบแจ้งหนี้: ' + err.message,
                },
                500,
            );
        }
    }

    async function saveInvoiceImage(context) {
        try {
            const billId = parseInt(context.params.id);
            const { image_base64 } = context.input;
            if (!image_base64)
                return reply(
                    {
                        error: 'ไม่พบข้อมูลรูปภาพ',
                    },
                    400,
                );
            const imagePath = saveBase64File(image_base64, 'invoices', `inv_${billId}`);
            if (!imagePath)
                return reply(
                    {
                        error: 'บันทึกภาพไม่สำเร็จ',
                    },
                    400,
                );
            await audit(pool, context, 'invoice.image', 'bills', billId, { image_url: imagePath });
            return reply(
                {
                    message: 'บันทึกรูปภาพใบแจ้งหนี้เรียบร้อยแล้ว',
                    image_url: imagePath,
                },
                200,
            );
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                500,
            );
        }
    }
    async function updateInvoiceRemarks(context) {
        if (typeof context.input.remarks !== 'string' || context.input.remarks.length > 5000)
            throw fail('ระบุหมายเหตุไม่เกิน 5,000 ตัวอักษร');
        const metadata = require('../models/invoice-metadata.model');
        await tx(pool, async (db) => {
            const bill = await metadata.lockBill(db, context.params.id);
            if (!bill) throw fail('ไม่พบใบแจ้งหนี้', 404);
            if (bill.payment_status === 'paid')
                throw fail('ใบแจ้งหนี้ชำระแล้ว ไม่สามารถแก้ไขหมายเหตุย้อนหลัง', 409);
            await audit(db, context, 'invoice.remarks', 'bills', Number(context.params.id), {
                remarks: context.input.remarks.trim(),
            });
            await audit(db, context, 'invoice.image', 'bills', Number(context.params.id), {
                image_url: null,
            });
            await metadata.clearQueuedImage(db, context.params.id);
        });
        return reply({ message: 'บันทึกหมายเหตุแล้ว' }, 200);
    }
    return {
        cancelInvoice,
        updateInvoiceRemarks,
        sendInvoice,
        sendAllInvoices,
        createPenaltyPolicy,
        listPenaltyPolicies,
        listInvoices,
        getInvoice,
        generateInvoices,
        saveInvoiceImage,
    };
};
