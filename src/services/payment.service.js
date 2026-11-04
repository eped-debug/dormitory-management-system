'use strict';
module.exports = function createPaymentService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/payment.model');
    const crypto = require('node:crypto');
    const { audit } = require('./audit.service');
    const { reply } = require('../utils/response');
    async function reviewPayment(context) {
        const b = context.input;
        if (!['verified', 'rejected'].includes(b.verify_status)) throw fail('สถานะไม่ถูกต้อง');
        if (b.verify_status === 'rejected' && !b.review_note?.trim()) throw fail('กรุณาระบุเหตุผลที่ไม่ผ่าน');
        await tx(pool, async (db) => {
            const payment = (await model.findPaymentsForReviewPayment(db, [context.params.id])).rows[0];
            if (!payment || payment.verify_status !== 'pending') throw fail('รายการนี้ไม่ได้รอตรวจ');
            await model.updatePaymentsForReviewPayment(db, [
                b.verify_status,
                context.actor.admin_id,
                b.review_note || null,
                payment.payment_id,
            ]);
            await model.updateBillsForReviewPayment(db, [
                b.verify_status === 'verified' ? 'paid' : 'unpaid',
                payment.bill_id,
            ]);
            await model.insertLineNotificationsForReviewPayment(db, [
                payment.tenant_id,
                payment.bill_id,
                payment.payment_id,
                b.verify_status,
                `payment:${payment.payment_id}`,
                JSON.stringify({
                    messages: [
                        {
                            type: 'text',
                            text:
                                b.verify_status === 'verified'
                                    ? 'ยืนยันการชำระเงินแล้ว'
                                    : 'หลักฐานการชำระเงินไม่ผ่าน: ' + b.review_note,
                        },
                    ],
                    retry_key: crypto.randomUUID(),
                }),
            ]);
            await audit(db, context, 'payment.review', 'payments', payment.payment_id, b, b.review_note);
        });
        return reply(
            {
                message: 'บันทึกผลตรวจแล้ว และเข้าคิวแจ้งผู้เช่าผ่าน LINE',
            },
            200,
        );
    }

    async function listPayments(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let list = [];
            {
                const result = await model.findPaymentsForListPayments(pool, [
                    dormId,
                    context.query.billing_month || null,
                ]);
                list = result.rows;
            }
            return reply(
                {
                    payments: list,
                },
                200,
            );
        } catch (err) {
            console.error('List payments error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลการชำระเงิน',
                },
                500,
            );
        }
    }
    return { reviewPayment, listPayments };
};
