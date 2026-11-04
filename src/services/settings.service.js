'use strict';
module.exports = function createSettingsService(ctx) {
    const { fail } = require('../utils/errors');
    const model = require('../models/settings.model');
    const { pool } = ctx;
    const { reply } = require('../utils/response');
    const { encryptSecret } = require('../utils/encryption');
    async function updatePolicies(context) {
        const b = context.input;
        if (
            b.invoice_remarks !== undefined &&
            (typeof b.invoice_remarks !== 'string' || b.invoice_remarks.length > 5000)
        )
            throw fail('หมายเหตุไม่เกิน 5,000 ตัวอักษร');
        if (
            b.invoice_due_day !== undefined &&
            (!Number.isInteger(Number(b.invoice_due_day)) ||
                Number(b.invoice_due_day) < 1 ||
                Number(b.invoice_due_day) > 31)
        )
            throw fail('วันที่กำหนดชำระต้องอยู่ระหว่าง 1–31');
        for (const k of ['staff_invitation_valid_days'])
            if (!Number.isInteger(Number(b[k])) || Number(b[k]) < 1)
                throw fail('อายุคำเชิญต้องเป็นจำนวนวันมากกว่าศูนย์');
        if (!Number.isInteger(Number(b.price_notice_days)) || Number(b.price_notice_days) < 0)
            throw fail('จำนวนวันแจ้งล่วงหน้าไม่ถูกต้อง');
        if (
            b.invoice_auto_send !== undefined &&
            (typeof b.invoice_auto_send !== 'boolean' ||
                !Number.isInteger(Number(b.invoice_send_day)) ||
                Number(b.invoice_send_day) < 1 ||
                Number(b.invoice_send_day) > 28 ||
                !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.invoice_send_time || ''))
        )
            throw fail('ตั้งเวลาส่งใบแจ้งหนี้ไม่ถูกต้อง');
        await model.updateDormSettingsForUpdatePolicies(pool, [
            null,
            b.staff_invitation_valid_days,
            b.price_notice_days,
            context.dormId,
            b.invoice_auto_send ?? null,
            b.invoice_send_day ?? null,
            b.invoice_send_time ?? null,
        ]);
        if (b.invoice_due_day !== undefined)
            await require('./audit.service').audit(
                pool,
                context,
                'billing.due_policy',
                'dorm_settings',
                context.dormId,
                { invoice_due_day: Number(b.invoice_due_day) },
            );
        if (
            b.invoice_remarks !== undefined &&
            b.invoice_remarks !== (await model.invoiceRemarks(pool, context.dormId))
        ) {
            await require('../models/transaction')(pool, async (db) => {
                const { audit } = require('./audit.service');
                await audit(db, context, 'billing.remarks_policy', 'dorm_settings', context.dormId, {
                    remarks: b.invoice_remarks,
                });
                for (const bill of await model.openBills(db, context.dormId)) {
                    await audit(db, context, 'invoice.remarks', 'bills', bill.bill_id, {
                        remarks: b.invoice_remarks,
                    });
                    await audit(db, context, 'invoice.image', 'bills', bill.bill_id, { image_url: null });
                    await require('../models/invoice-metadata.model').clearQueuedImage(db, bill.bill_id);
                }
            });
        }
        return reply(
            {
                message: 'บันทึกนโยบายแล้ว มีผลกับคำขอใหม่',
            },
            200,
        );
    }

    async function updateSettings(context) {
        const banks = context.input.bank_accounts;
        if (
            banks !== undefined &&
            (!Array.isArray(banks) ||
                banks.length > 20 ||
                banks.some(
                    (x) =>
                        !x.bank_name?.trim() ||
                        !/^\d+$/.test(x.bank_account_number || '') ||
                        String(x.bank_account_number).length > 30 ||
                        !x.bank_account_name?.trim() ||
                        x.bank_name.length > 150 ||
                        x.bank_account_name.length > 150,
                ))
        )
            throw fail('กรอกธนาคาร เลขบัญชี และชื่อบัญชีให้ครบ (ไม่เกิน 20 บัญชี)');
        if (
            banks &&
            new Set(banks.map((x) => x.bank_name.trim() + '|' + x.bank_account_number)).size !== banks.length
        )
            throw fail('บัญชีธนาคารซ้ำ');
        if (
            [
                'line_channel_id',
                'line_channel_secret',
                'line_channel_token',
                'line_liff_id',
                'line_provider_id',
            ].some((key) => context.input[key])
        )
            throw fail('กรุณาใช้ตัวช่วยเชื่อมต่อ LINE OA ในหน้าตั้งค่า', 400);
        try {
            const dormId = parseInt(context.params.dormId);
            const {
                name,
                address,
                phone,
                promptpay_id,
                line_channel_id,
                line_channel_secret,
                line_channel_token,
                line_liff_id,
                water_tenant_can_record,
            } = context.input;
            {
                await model.updateDormsForUpdateSettings(pool, [
                    name ? name.trim() : null,
                    address ? address.trim() : null,
                    phone ? phone.trim() : null,
                    promptpay_id ? promptpay_id.trim() : null,
                    dormId,
                    context.input.province || null,
                    context.input.district || null,
                    context.input.subdistrict || null,
                    context.input.postal_code || null,
                ]);

                if (banks)
                    await require('../models/transaction')(pool, async (db) => {
                        await db.query('SELECT dorm_id FROM dorms WHERE dorm_id=$1 FOR UPDATE', [dormId]);
                        await db.query('UPDATE dorm_bank_accounts SET is_active=false WHERE dorm_id=$1', [
                            dormId,
                        ]);
                        for (const x of banks)
                            await db.query(
                                'INSERT INTO dorm_bank_accounts(dorm_id,bank_name,bank_account_number,bank_account_name) VALUES($1,$2,$3,$4) ON CONFLICT(dorm_id,bank_name,bank_account_number) DO UPDATE SET bank_account_name=EXCLUDED.bank_account_name,is_active=true',
                                [
                                    dormId,
                                    x.bank_name.trim(),
                                    x.bank_account_number,
                                    x.bank_account_name.trim(),
                                ],
                            );
                    });
                if (typeof water_tenant_can_record === 'boolean') {
                    await model.insertDormMeterPermissionsForUpdateSettings(pool, [
                        dormId,
                        water_tenant_can_record,
                    ]);
                }
            }
            return reply(
                {
                    message: 'บันทึกการตั้งค่าหอพักเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Update dorm settings error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการบันทึกการตั้งค่า: ' + err.message,
                },
                500,
            );
        }
    }
    return { updatePolicies, updateSettings };
};
