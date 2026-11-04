'use strict';
module.exports = ({ pool }) => {
    const model = require('../models/registration-notification.model'),
        tx = require('../models/transaction'),
        { audit } = require('./audit.service'),
        { lineConfig } = require('../config/line'),
        platform = require('./line-platform.service'),
        axios = require('axios');
    async function enqueue(db, context, reg, status, note = '') {
        const config = await lineConfig(reg.dorm_id, db);
        const link = config.liff_id
            ? '\nเปิดตรวจรายละเอียด: https://liff.line.me/' + config.liff_id + '?dorm_id=' + reg.dorm_id
            : '';
        const text =
            (status === 'approved'
                ? 'การลงทะเบียนและเอกสารของคุณผ่านการตรวจสอบแล้ว เข้าพักได้ตามข้อมูลที่ได้รับอนุมัติ'
                : 'เอกสารลงทะเบียนต้องแก้ไข\nความคิดเห็นจากเจ้าของ: ' + note
            ).slice(0, 4300) + link;
        return model.queue(db, context, reg, status, note, [{ type: 'text', text }]);
    }
    async function deliver(id) {
        return tx(pool, async (db) => {
            const job = await model.lock(db, id);
            if (!job) return { sent: false, skipped: true };
            const last = await model.last(db, id);
            if (last?.sent) return { sent: true };
            if (last && (last.attempt >= 5 || Date.parse(last.retry_at) > Date.now()))
                return { sent: false, queued: true };
            const attempt = (last?.attempt || 0) + 1;
            let sent = false,
                error = null;
            try {
                if (!/^U[0-9a-f]{32}$/.test(job.new_data.recipient))
                    throw Error('ผู้สมัครยังไม่มีบัญชี LINE ที่ยืนยันแล้ว');
                const token = await platform.messagingToken(db, job.dorm_id);
                try {
                    await axios.post(
                        'https://api.line.me/v2/bot/message/push',
                        { to: job.new_data.recipient, messages: job.new_data.messages },
                        {
                            ...platform.options(token),
                            headers: {
                                ...platform.options(token).headers,
                                'X-Line-Retry-Key': job.new_data.retry_key,
                            },
                        },
                    );
                } catch (e) {
                    if (!(e.response?.status === 409 && e.response.headers?.['x-line-accepted-request-id']))
                        throw e;
                }
                sent = true;
            } catch (e) {
                error = e.response?.data?.message || e.message;
            }
            await audit(
                db,
                { dormId: job.dorm_id, system: true },
                'registration.notification.attempt',
                'tenant_registrations',
                job.target_id,
                {
                    job_id: id,
                    sent,
                    error,
                    attempt,
                    retry_at: new Date(Date.now() + Math.min(30, attempt * attempt) * 60000).toISOString(),
                },
            );
            return { sent, error, queued: !sent };
        });
    }
    async function tick() {
        for (const job of await model.pending(pool)) {
            try {
                await deliver(job.audit_log_id);
            } catch (error) {
                console.error('Registration notification worker:', error.message);
            }
        }
    }
    async function deliverSafely(id) {
        try {
            return await deliver(id);
        } catch (error) {
            console.error('Registration notification deferred:', error.message);
            return { sent: false, queued: true };
        }
    }
    return { enqueue, deliver, deliverSafely, tick };
};
