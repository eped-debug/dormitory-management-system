'use strict';
module.exports = function createLiffService(ctx) {
    const model = require('../models/liff.model');
    const { pool } = ctx;
    const { fail } = require('../utils/errors');
    const { reply } = require('../utils/response');
    const { lineConfig } = require('../config/line');
    const { billTotal } = require('./billing-policy.service');
    const { date } = require('../utils/date');
    const { generatePromptPayPayload } = require('../utils/promptpay');
    const tx = require('../models/transaction');
    const { saveBase64File } = require('../utils/uploads');
    const { audit } = require('./audit.service');
    const crypto = require('node:crypto');
    async function getPublicDorm(context) {
        const id = Number(context.params.dormId);
        const dorm = (await model.findDormsForGetPublicDorm(pool, [id])).rows[0];
        if (!dorm) throw fail('ไม่พบหอพัก', 404);
        const rooms = (await model.findTenantRegistrationsForGetPublicDorm(pool, [id])).rows;
        const requirements = (await model.findDormDocumentRequirementsForGetPublicDorm(pool, [id])).rows;
        return reply(
            {
                dorm,
                rooms,
                floors: [...new Set(rooms.map((r) => r.floor))],
                document_requirements: requirements,
                ...(await lineConfig(id, pool)),
            },
            200,
        );
    }

    async function getTenantPortal(context) {
        const { lineUserId: uid, lineDormId: did } = context;
        const tenant = (await model.findTenantsForGetTenantPortal(pool, [uid, did])).rows[0];
        const reg = (await model.findTenantRegistrationsForGetTenantPortal(pool, [uid, did])).rows[0];
        const documents = (await model.findTenantRegistrationDocumentsForGetTenantPortal(pool, [uid, did]))
            .rows;
        if (!tenant)
            return reply(
                {
                    is_registered: !!reg,
                    status: reg?.status,
                    registration: reg,
                    documents,
                },
                200,
            );
        const selectedMonth = context.query.billing_month || require('../utils/date').month() + '-01';
        const announcementDate =
            selectedMonth.slice(0, 7) === require('../utils/date').month() ? date() : selectedMonth;
        const bills = (await model.findBillsForGetTenantPortal(pool, [tenant.tenant_id])).rows;
        for (const bill of bills) {
            Object.assign(bill, await billTotal(pool, bill));
            bill.billing_month = date(bill.billing_month);
            bill.promptpay_payload = generatePromptPayPayload(tenant.promptpay_id, bill.total_amount);
            bill.items = (
                await require('../models/billing.model').findBillItemsForGetInvoice(pool, [bill.bill_id])
            ).rows;
            Object.assign(bill, await require('../models/invoice-metadata.model').get(pool, bill.bill_id));
        }
        const issues = (await model.findIssuesForGetTenantPortal(pool, [tenant.tenant_id])).rows;
        for (const issue of issues)
            issue.cancellation_request =
                (await model.findAuditLogsForGetTenantPortal(pool, [did, issue.issue_id])).rows[0] || null;
        const readings = (await model.findMeterReadingsForGetTenantPortal(pool, [tenant.tenant_id])).rows;
        return reply(
            {
                is_registered: true,
                status: 'active',
                tenant,
                bank_accounts: (
                    await pool.query(
                        'SELECT bank_name,bank_account_number,bank_account_name FROM dorm_bank_accounts WHERE dorm_id=$1 AND is_active ORDER BY bank_account_id',
                        [did],
                    )
                ).rows,
                billing_month: selectedMonth,
                announcement_as_of: announcementDate,
                announcements: (await model.activeAnnouncements(pool, did, announcementDate)).rows.map(
                    (a) => ({
                        ...a,
                        effective_from: date(a.effective_from),
                    }),
                ),
                current_bill:
                    bills.find((b) => b.billing_month === selectedMonth && b.payment_status === 'unpaid') ||
                    null,
                payment_history: bills,
                issues,
                equipment: (
                    await pool.query(
                        'SELECT room_equipment_id,equipment_name,category_name,quantity,brand,model FROM room_equipment WHERE room_id=$1 AND dorm_id=$2 AND is_active AND is_repairable AND category_name IS NOT NULL ORDER BY category_name,equipment_name',
                        [tenant.room_id, did],
                    )
                ).rows,
                documents,
                meter_history: readings.map((r) => ({ ...r, billing_month: date(r.billing_month) })),
            },
            200,
        );
    }

    async function registerTenant(context) {
        const b = context.input;
        const did = context.lineDormId,
            uid = context.lineUserId;
        if (!b.full_name?.trim() || !b.phone?.trim() || !b.room_number)
            throw fail('กรุณากรอกชื่อ เบอร์โทร และห้องพัก');
        for (const key of ['car_count', 'motorcycle_count'])
            if (!Number.isInteger(Number(b[key] || 0)) || Number(b[key] || 0) < 0)
                throw fail('จำนวนยานพาหนะต้องเป็นจำนวนเต็มตั้งแต่ศูนย์');
        await tx(pool, async (db) => {
            const settings = (await model.findDormSettingsForRegisterTenant(db, [did])).rows[0];
            const active = (await model.findTenantsForRegisterTenant(db, [did, uid])).rowCount;
            if (active) throw fail('ท่านมีห้องพักอยู่แล้ว');
            const room = (
                await model.findRoomsForRegisterTenant(db, [
                    did,
                    Number(b.floor),
                    String(b.room_number).trim(),
                ])
            ).rows[0];
            if (!room || room.status !== 'vacant') throw fail('ห้องนี้ไม่ว่าง');
            const requirements = (await model.findDormDocumentRequirementsForRegisterTenant(db, [did])).rows;
            const docs = Array.isArray(b.documents) ? b.documents : [];
            if (new Set(docs.map((d) => Number(d.requirement_id))).size !== docs.length)
                throw fail('ประเภทเอกสารซ้ำ');
            for (const q of requirements)
                if (
                    q.is_required &&
                    !docs.some((d) => Number(d.requirement_id) === q.requirement_id && d.base64_content)
                )
                    throw fail(`กรุณาแนบ ${q.document_name}`);
            const reg = (
                await model.insertTenantRegistrationsForRegisterTenant(db, [
                    did,
                    uid,
                    b.full_name.trim(),
                    b.phone.trim(),
                    room.room_id,
                    Number(b.car_count || 0),
                    Number(b.motorcycle_count || 0),
                ])
            ).rows[0];
            for (const doc of docs) {
                if (!requirements.some((q) => q.requirement_id === Number(doc.requirement_id)))
                    throw fail('ประเภทเอกสารไม่ตรงกับหอพัก');
                const storage = saveBase64File(doc.base64_content, 'documents', 'registration');
                if (!storage) throw fail('บันทึกเอกสารไม่สำเร็จ');
                await model.insertTenantRegistrationDocumentsForRegisterTenant(db, [
                    did,
                    reg.registration_id,
                    doc.requirement_id,
                    storage,
                    doc.filename || 'document.jpg',
                ]);
            }
        });
        return reply(
            {
                message: 'ส่งคำขอลงทะเบียนสำเร็จ กรุณารอเจ้าของหอพักตรวจสอบ',
            },
            200,
        );
    }

    async function resubmitDocument(context) {
        const b = context.input;
        await tx(pool, async (db) => {
            const reg = (
                await model.findTenantRegistrationsForResubmitDocument(db, [
                    b.registration_id,
                    context.lineDormId,
                    context.lineUserId,
                ])
            ).rows[0];
            if (!reg || reg.status !== 'pending') throw fail('คำขอหมดอายุ กรุณาลงทะเบียนใหม่');
            const previous = (
                await model.findTenantRegistrationDocumentsForResubmitDocument(db, [
                    reg.registration_id,
                    b.requirement_id,
                ])
            ).rows[0];
            if (previous?.review_status !== 'needs_correction') throw fail('เอกสารนี้ไม่ได้ถูกขอให้แก้ไข');
            const storage = saveBase64File(b.base64_content, 'documents', 'correction');
            if (!storage) throw fail('บันทึกไฟล์ไม่สำเร็จ');
            await model.insertTenantRegistrationDocumentsForResubmitDocument(db, [
                reg.dorm_id,
                reg.registration_id,
                b.requirement_id,
                previous.attempt_no + 1,
                storage,
                b.filename || 'document.jpg',
            ]);
        });
        return reply(
            {
                message: 'ส่งเอกสารแก้ไขเรียบร้อยแล้ว',
            },
            200,
        );
    }

    async function cancelRegistration(context) {
        const result = await model.updateTenantRegistrationsForCancelRegistration(pool, [
            context.input.reason || null,
            context.lineUserId,
            context.input.registration_id,
            context.lineDormId,
        ]);
        if (!result.rowCount) throw fail('ไม่พบคำขอที่ยกเลิกได้');
        return reply(
            {
                message: 'ยกเลิกคำขอแล้ว',
            },
            200,
        );
    }

    async function respondToAppointment(context) {
        await tx(pool, async (db) => {
            const issue = (
                await model.findIssuesForRespondToAppointment(db, [
                    context.params.id,
                    context.lineUserId,
                    context.lineDormId,
                ])
            ).rows[0];
            if (!issue || ['done', 'cancelled'].includes(issue.status))
                throw fail('ไม่พบรายการซ่อมที่ตอบรับได้');
            context.auditTenantId = issue.tenant_id;
            const a = (
                await model.findIssueAppointmentsForRespondToAppointment(db, [
                    issue.issue_id,
                    context.input.appointment_id,
                ])
            ).rows[0];
            if (!a) throw fail('นัดหมายเปลี่ยนไปแล้ว กรุณาโหลดใหม่');
            const confirm = context.input.action === 'confirm';
            const reschedule = context.input.action === 'reschedule';
            const cancel = context.input.action === 'cancel';
            if (!confirm && !reschedule && !cancel) throw fail('คำสั่งไม่ถูกต้อง');
            if (confirm && a.status !== 'pending') throw fail('นัดหมายนี้ได้รับคำตอบแล้ว');
            if (!confirm && !context.input.reason?.trim())
                throw fail(reschedule ? 'กรุณาระบุเหตุผลและวันเวลาที่สะดวก' : 'กรุณาระบุเหตุผลที่ยกเลิกนัด');
            await model.updateIssueAppointmentsForRespondToAppointment(db, [
                confirm ? 'confirmed' : 'cancelled',
                issue.tenant_id,
                confirm ? null : context.input.reason,
                a.appointment_id,
            ]);
            await audit(
                db,
                context,
                confirm
                    ? 'appointment.confirm'
                    : reschedule
                      ? 'appointment.reschedule'
                      : 'appointment.cancel_requested',
                'issue_appointments',
                a.appointment_id,
                context.input,
                context.input.reason,
            );
        });
        return reply(
            {
                message:
                    context.input.action === 'cancel'
                        ? 'ส่งคำขอยกเลิกนัดแล้ว เจ้าหน้าที่เห็นผลในระบบ'
                        : 'บันทึกคำตอบแล้ว เจ้าหน้าที่เห็นผลในรายการแจ้งซ่อม',
            },
            200,
        );
    }

    async function requestIssueCancellation(context) {
        if (!context.input.reason?.trim()) throw fail('กรุณาระบุเหตุผล');
        const issue = (
            await model.findIssuesForRequestIssueCancellation(pool, [
                context.params.id,
                context.lineUserId,
                context.lineDormId,
            ])
        ).rows[0];
        if (!issue) throw fail('ไม่พบรายการที่ขอยกเลิกได้');
        context.auditTenantId = issue.tenant_id;
        await audit(
            pool,
            context,
            'issue.cancel_requested',
            'issues',
            issue.issue_id,
            {},
            context.input.reason.trim(),
        );
        return reply(
            {
                message: 'ส่งคำขอยกเลิกแล้ว รอเจ้าหน้าที่พิจารณา',
            },
            200,
        );
    }

    async function submitMeter(context) {
        const b = context.input,
            type = b.utility_type || 'water';
        if (
            !['water', 'electric'].includes(type) ||
            !Number.isFinite(Number(b.current_value)) ||
            Number(b.current_value) < 0 ||
            !b.photo_base64
        )
            throw fail('กรอกประเภท เลขมิเตอร์ และแนบภาพให้ครบ');
        const month =
            b.billing_month ||
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Bangkok',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            })
                .format(new Date())
                .slice(0, 7) + '-01';
        await tx(pool, async (db) => {
            const stay = (await model.findTenantsForSubmitMeter(db, [context.lineDormId, context.lineUserId]))
                .rows[0];
            if (!stay) throw fail('ไม่พบห้องพักของท่าน', 403);
            const allowed = (
                await model.findDormMeterPermissionsForSubmitMeter(db, [context.lineDormId, type])
            ).rows[0];
            if (!allowed?.tenant_can_record)
                throw fail('หอพักไม่อนุญาตให้ผู้เช่าบันทึกมิเตอร์ประเภทนี้', 403);
            if (type === 'water' && stay.water_billing_type === 'flat')
                throw fail('ห้องนี้คิดค่าน้ำประปาเหมาจ่าย');
            const previous = (await model.findMeterReadingsForSubmitMeter(db, [stay.room_id, type, month]))
                .rows[0];
            const prev = Number(
                previous?.current_value ??
                    stay[type === 'water' ? 'initial_water_value' : 'initial_electric_value'] ??
                    0,
            );
            if (Number(b.current_value) < prev) throw fail('เลขมิเตอร์ต้องไม่น้อยกว่าครั้งก่อน');
            const existing = (await model.findMeterReadingsForSubmitMeter2(db, [stay.room_id, type, month]))
                .rows[0];
            if (existing && existing.status !== 'needs_correction')
                throw fail(
                    existing.status === 'confirmed'
                        ? 'มิเตอร์รอบนี้จัดเก็บแล้ว'
                        : 'ส่งมิเตอร์รอบนี้แล้ว กำลังรอเจ้าของตรวจสอบ',
                    409,
                );
            const photo = saveBase64File(b.photo_base64, 'meters', 'tenant_' + type);
            if (!photo) throw fail('บันทึกภาพไม่สำเร็จ');
            const batch = (
                await model.insertMeterPhotoBatchesForSubmitMeter(db, [
                    context.lineDormId,
                    stay.room_id,
                    type,
                    month,
                    photo,
                    stay.tenant_id,
                    stay.tenancy_id,
                ])
            ).rows[0];
            await model.insertMeterReadingsForSubmitMeter(db, [
                stay.room_id,
                type,
                month,
                prev,
                Number(b.current_value),
                batch.batch_id,
                stay.tenant_id,
                stay.tenancy_id,
            ]);
        });
        return reply(
            {
                message: 'ส่งมิเตอร์แล้ว รอเจ้าหน้าที่ตรวจสอบ',
            },
            200,
        );
    }

    async function submitPaymentProof(context) {
        try {
            const { bill_id, liff_user_id, amount, paid_at, slip_base64 } = context.input;
            if (!bill_id || !slip_base64) {
                return reply(
                    {
                        error: 'กรุณาแนบรูปภาพสลิปการโอนเงิน',
                    },
                    400,
                );
            }
            const billId = parseInt(bill_id);
            const owned = await model.findBillsForSubmitPaymentProof(pool, [
                billId,
                context.lineUserId,
                context.lineDormId,
            ]);
            if (!owned.rowCount)
                return reply(
                    {
                        error: 'ไม่พบใบแจ้งหนี้ที่ชำระได้ของท่าน',
                    },
                    403,
                );
            const expected = await billTotal(pool, owned.rows[0]);
            if (Math.round(Number(amount) * 100) !== Math.round(expected.total_amount * 100))
                return reply(
                    {
                        error: 'ยอดเงินไม่ตรง กรุณาโหลดใบแจ้งหนี้อีกครั้ง',
                    },
                    400,
                );
            const slipPath = saveBase64File(slip_base64, 'slips', `slip_bill${billId}`);
            if (!slipPath)
                return reply(
                    {
                        error: 'บันทึกสลิปไม่สำเร็จ',
                    },
                    400,
                );
            const slipHash = crypto
                .createHash('sha256')
                .update(Buffer.from(slip_base64.split(',').pop(), 'base64'))
                .digest('hex');
            {
                const dupCheck = await model.findPaymentsForSubmitPaymentProof(pool, [slipHash]);
                if (dupCheck.rows.length > 0) {
                    return reply(
                        {
                            error: 'สลิปนี้เคยถูกส่งในระบบแล้ว กรุณาตรวจสอบสลิปการโอนเงินอีกครั้ง',
                        },
                        400,
                    );
                }
                const client = await pool.connect();
                try {
                    await model.beginTransactionForSubmitPaymentProof(client, []);
                    await model.insertPaymentsForSubmitPaymentProof(client, [
                        billId,
                        parseFloat(amount || 0),
                        paid_at ? (/(Z|[+-]\d\d:\d\d)$/.test(paid_at) ? paid_at : paid_at + '+07:00') : null,
                        slipPath,
                        slipHash,
                    ]);
                    await model.updatePaymentsForSubmitPaymentProof(client, [
                        expected.late_fee_amount,
                        billId,
                    ]);
                    await model.updateBillsForSubmitPaymentProof(client, [billId]);
                    await model.commitTransactionForSubmitPaymentProof(client, []);
                } catch (err) {
                    await model.rollbackTransactionForSubmitPaymentProof(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'ส่งหลักฐานการชำระเงินเรียบร้อยแล้ว กำลังรอเจ้าหน้าที่ตรวจสอบ',
                },
                200,
            );
        } catch (err) {
            console.error('Submit payment slip error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการส่งหลักฐาน: ' + err.message,
                },
                500,
            );
        }
    }

    async function disputeInvoice(context) {
        const requests = require('../models/review-request.model');
        const reason = typeof context.input.reason === 'string' ? context.input.reason.trim() : '';
        if (!reason || reason.length > 2000)
            throw fail('ระบุเหตุผลที่ใบแจ้งหนี้ไม่ถูกต้อง ไม่เกิน 2,000 ตัวอักษร');
        await tx(pool, async (db) => {
            const bill = (
                await requests.lockTenantBill(db, context.params.id, context.lineUserId, context.lineDormId)
            ).rows[0];
            if (!bill || bill.document_status !== 'issued') throw fail('ไม่พบใบแจ้งหนี้ของท่าน', 404);
            if (bill.payment_status === 'paid')
                throw fail('ใบแจ้งหนี้นี้ชำระแล้ว กรุณาติดต่อเจ้าหน้าที่', 409);
            const previous = (
                await requests.latestRequest(
                    db,
                    context.lineDormId,
                    'bills',
                    bill.bill_id,
                    'invoice.disputed',
                )
            ).rows[0];
            if (previous?.reason === reason) return;
            await audit(
                db,
                { ...context, auditTenantId: bill.tenant_id },
                'invoice.disputed',
                'bills',
                bill.bill_id,
                {},
                reason,
            );
        });
        return reply({ message: 'ส่งเหตุผลให้เจ้าหน้าที่ตรวจสอบใบแจ้งหนี้แล้ว' }, 200);
    }

    async function completeRepair(context) {
        const requests = require('../models/review-request.model');
        await tx(pool, async (db) => {
            const issue = (
                await requests.lockTenantIssue(db, context.params.id, context.lineUserId, context.lineDormId)
            ).rows[0];
            if (!issue) throw fail('ไม่พบงานซ่อมของท่าน', 404);
            if (
                !issue.image_url?.trim() ||
                !issue.equipment_name_snapshot?.trim() ||
                !issue.equipment_category_snapshot?.trim()
            )
                throw fail(
                    'ข้อมูลแจ้งซ่อมเดิมไม่ครบ ต้องมีหมวด อุปกรณ์ และภาพก่อนซ่อม กรุณาติดต่อเจ้าของหอพัก',
                    409,
                );
            if (issue.status === 'done') {
                if (!issue.after_image_url?.trim())
                    throw fail('รายการนี้ยังไม่มีภาพหลังซ่อม กรุณาติดต่อเจ้าของหอพัก', 409);
                return;
            }
            const request = (
                await requests.latestRequest(db, context.lineDormId, 'issues', issue.issue_id, [
                    'issue.completion_requested',
                    'issue.update',
                ])
            ).rows[0];
            if (issue.status !== 'in_progress' || request?.action !== 'issue.completion_requested')
                throw fail('เจ้าหน้าที่ยังไม่ได้แจ้งว่าซ่อมเสร็จ', 409);
            const photo = require('../utils/repair-photo').repairPhoto(
                context.input.after_image_base64,
                'repair_after',
            );
            await requests.completeIssue(db, issue.issue_id, photo);
            await audit(
                db,
                { ...context, auditTenantId: issue.tenant_id },
                'issue.completed_by_tenant',
                'issues',
                issue.issue_id,
                { after_image_url: photo },
            );
        });
        return reply({ message: 'บันทึกรูปหลังซ่อมและยืนยันซ่อมเสร็จแล้ว' }, 200);
    }

    async function submitIssue(context) {
        const b = context.input;
        if (
            !['number', 'string'].includes(typeof b.room_equipment_id) ||
            !Number.isInteger(Number(b.room_equipment_id)) ||
            Number(b.room_equipment_id) < 1 ||
            typeof b.description !== 'string' ||
            !b.description.trim() ||
            b.description.trim().length > 5000
        )
            throw fail('เลือกอุปกรณ์หนึ่งรายการและระบุอาการเสียไม่เกิน 5,000 ตัวอักษร');
        if (!['normal', 'medium', 'urgent'].includes(b.priority || 'normal'))
            throw fail('ระดับความเร่งด่วนไม่ถูกต้อง');
        await tx(pool, async (db) => {
            const stay = (await model.findTenantsForSubmitIssue(db, [context.lineUserId, context.lineDormId]))
                .rows[0];
            if (!stay) throw fail('ไม่พบห้องพักของท่าน', 403);
            const equipment = (
                await db.query(
                    "SELECT * FROM room_equipment WHERE room_equipment_id=$1 AND room_id=$2 AND dorm_id=$3 AND is_active AND is_repairable AND NULLIF(btrim(category_name),'') IS NOT NULL AND NULLIF(btrim(equipment_name),'') IS NOT NULL FOR SHARE",
                    [Number(b.room_equipment_id), stay.room_id, context.lineDormId],
                )
            ).rows[0];
            if (!equipment) throw fail('อุปกรณ์ไม่อยู่ในห้องพักของท่าน หรือเจ้าของยังไม่กำหนดหมวด', 403);
            const image = require('../utils/repair-photo').repairPhoto(b.image_base64, 'repair_before');
            await db.query(
                "INSERT INTO issues(tenant_id,tenancy_id,room_id,category,description,image_url,priority,room_equipment_id) VALUES($1,$2,$3,'equipment',$4,$5,$6,$7)",
                [
                    stay.tenant_id,
                    stay.tenancy_id,
                    stay.room_id,
                    b.description.trim(),
                    image,
                    b.priority || 'normal',
                    equipment.room_equipment_id,
                ],
            );
        });
        return reply({ message: 'ส่งคำขอแจ้งซ่อมอุปกรณ์แล้ว' }, 200);
    }
    return {
        disputeInvoice,
        completeRepair,
        getPublicDorm,
        getTenantPortal,
        registerTenant,
        resubmitDocument,
        cancelRegistration,
        respondToAppointment,
        requestIssueCancellation,
        submitMeter,
        submitPaymentProof,
        submitIssue,
    };
};
