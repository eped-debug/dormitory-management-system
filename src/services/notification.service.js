'use strict';
module.exports = function createNotificationService(ctx) {
    const model = require('../models/notification.model');
    const { pool } = ctx;
    const { fail } = require('../utils/errors');
    const { publicUrl } = require('../config/line');
    const crypto = require('node:crypto');
    const tx = require('../models/transaction');
    const { billTotal } = require('./billing-policy.service');
    const { lineConfig } = require('../config/line');
    const { date } = require('../utils/date');
    const axios = require('axios');
    const { decryptSecret } = require('../utils/encryption');
    async function enqueueInvoice(id, at, image) {
        const bill = (await model.findBillsForNotification(pool, [id])).rows[0];
        if (!bill) throw fail('ไม่พบใบแจ้งหนี้ที่ส่งได้', 404);
        publicUrl();
        if (!image)
            image = (await require('../models/invoice-metadata.model').get(pool, id)).invoice_image_url;
        const key = `invoice:${id}:${at.toISOString().slice(0, 16)}`;
        return (
            await model.insertLineNotificationsForNotification(pool, [
                bill.tenant_id,
                id,
                JSON.stringify({
                    image_url: image || null,
                    retry_key: crypto.randomUUID(),
                }),
                key,
                at,
            ])
        ).rows[0];
    }
    async function deliver(id) {
        return tx(pool, async (db) => {
            const n = (await model.findLineNotificationsForNotification(db, [id])).rows[0];
            if (!n) throw fail('ไม่พบรายการส่ง');
            if (n.status === 'sent')
                return {
                    sent: true,
                };
            const t = (await model.findTenantsForNotification(db, [n.tenant_id])).rows[0];
            let error;
            try {
                if (!t?.access_token_encrypted) throw fail('ยังไม่ได้ตั้ง Channel access token');
                const recipient = t.line_oa_user_id || t.line_liff_user_id;
                if (!/^U[0-9a-f]{32}$/.test(recipient || ''))
                    throw fail('บัญชีผู้เช่าเป็น ID ทดสอบ กรุณาลงทะเบียนด้วย LINE จริง');
                let messages = n.message_payload.messages;
                if (n.notification_type === 'repair') {
                    const appointment = (
                        await model.findIssueAppointmentsForNotification(db, [n.appointment_id])
                    ).rows[0];
                    if (
                        !appointment ||
                        appointment.status !== 'pending' ||
                        ['done', 'cancelled'].includes(appointment.issue_status)
                    )
                        throw fail('นัดหมายนี้ได้รับคำตอบ เปลี่ยนนัด หรือปิดงานแล้ว');
                }
                if (n.notification_type === 'price_announcement') {
                    const announcement = (
                        await model.findPriceAnnouncementsForNotification(db, [n.announcement_id])
                    ).rows[0];
                    if (announcement?.status !== 'published') throw fail('ประกาศถูกยกเลิกแล้ว');
                }
                if (n.notification_type === 'invoice') {
                    const b = (await model.findBillsForNotification2(db, [n.bill_id])).rows[0];
                    if (b.document_status !== 'issued' || b.payment_status !== 'unpaid')
                        throw fail('ใบแจ้งหนี้ถูกยกเลิกหรือชำระแล้ว');
                    const total = await billTotal(db, b);
                    const config = await lineConfig(t.dorm_id, pool);
                    const link = config.liff_id
                        ? `https://liff.line.me/${config.liff_id}?dorm_id=${t.dorm_id}`
                        : `${publicUrl()}/liff-app.html?dorm_id=${t.dorm_id}`;
                    messages = [
                        {
                            type: 'text',
                            text: `แจ้งหนี้ ${date(b.billing_month).slice(0, 7)}\n${b.dorm_name} ห้อง ${b.room_number}\nยอดชำระ ${total.total_amount.toFixed(2)} บาท\nครบกำหนด ${date(b.due_date)}\nดูรายละเอียดและ QR ชำระเงิน: ${link}`,
                        },
                    ];
                    const image = await ctx.invoiceImages.ensure(db, n.bill_id, total, t.dorm_id);
                    await model.updateLineNotificationsForNotification(db, [
                        JSON.stringify({ image_url: image }),
                        id,
                    ]);
                    if (image) {
                        const url = new URL(image, publicUrl());
                        if (
                            url.origin !== publicUrl() ||
                            !/^\/uploads\/invoices\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png)$/.test(url.pathname)
                        )
                            throw fail('URL รูปใบแจ้งหนี้ไม่ถูกต้อง');
                        messages.push({
                            type: 'image',
                            originalContentUrl: url.href,
                            previewImageUrl: url.href,
                        });
                    }
                }
                const key = n.message_payload.retry_key || crypto.randomUUID();
                await model.updateLineNotificationsForNotification(db, [
                    JSON.stringify({
                        retry_key: key,
                    }),
                    id,
                ]);
                try {
                    await axios.post(
                        'https://api.line.me/v2/bot/message/push',
                        {
                            to: recipient,
                            messages,
                        },
                        {
                            headers: {
                                Authorization:
                                    'Bearer ' +
                                    (await require('./line-platform.service').messagingToken(
                                        pool,
                                        t.dorm_id,
                                    )),
                                'X-Line-Retry-Key': key,
                            },
                            timeout: 15000,
                        },
                    );
                } catch (e) {
                    if (!(e.response?.status === 409 && e.response?.headers?.['x-line-accepted-request-id']))
                        throw e;
                }
                await model.updateLineNotificationsForNotification2(db, [id]);
                return {
                    sent: true,
                };
            } catch (e) {
                error = e.response?.data?.message || e.message;
            }
            await model.updateLineNotificationsForNotification3(db, [error, id]);
            return {
                sent: false,
                error,
            };
        });
    }
    async function tick() {
        await ctx.registrationNotifications.tick();
        await model.updateStaffInvitationsForNotification(pool, []);
        const automatic = (await model.findDormSettingsForNotification(pool, [])).rows;
        for (const bill of automatic) {
            try {
                await enqueueInvoice(bill.bill_id, new Date(`${bill.today}T${bill.invoice_send_time}+07:00`));
            } catch (error) {
                console.error('Automatic invoice ' + bill.bill_id + ': ' + error.message);
            }
        }
        const pending = (await model.findLineNotificationsForNotification2(pool, [])).rows;
        for (const n of pending) await deliver(n.notification_id);
    }
    return { enqueueInvoice, deliver, tick };
};
