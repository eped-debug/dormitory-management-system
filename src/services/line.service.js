'use strict';
module.exports = function createLineService(ctx) {
    const { reply } = require('../utils/response');
    const model = require('../models/line.model');
    const { pool } = ctx;
    const { fail } = require('../utils/errors');
    const crypto = require('node:crypto');
    const axios = require('axios');
    const { deliver } = ctx.notifications;
    const { decryptSecret } = require('../utils/encryption');
    async function listNotifications(context) {
        return reply(
            {
                notifications: (await model.findLineNotificationsForListNotifications(pool, [context.dormId]))
                    .rows,
            },
            200,
        );
    }

    async function retryNotification(context) {
        const n = (
            await model.findLineNotificationsForRetryNotification(pool, [
                context.params.notificationId,
                context.dormId,
            ])
        ).rows[0];
        if (!n) throw fail('ไม่พบรายการที่ส่งซ้ำได้', 404);
        if (Date.now() - new Date(n.created_at).getTime() >= 86400000)
            await model.updateLineNotificationsForRetryNotification(pool, [
                JSON.stringify({
                    retry_key: crypto.randomUUID(),
                }),
                n.notification_id,
            ]);
        const result = await deliver(n.notification_id);
        return reply(
            {
                message: result.sent ? 'LINE รับคำขอแล้ว' : result.error,
                ...result,
            },
            result.sent ? 200 : 502,
        );
    }

    async function handleWebhook(context) {
        const channel = await require('../models/line-connection.model').get(pool, context.params.dormId);
        if (!channel?.is_active) throw fail('ไม่พบ LINE channel', 404);
        const expected = crypto
            .createHmac('sha256', decryptSecret(channel.channel_secret_encrypted))
            .update(context.rawBody || Buffer.alloc(0))
            .digest();
        const actual = Buffer.from(context.headers['x-line-signature'] || '', 'base64');
        if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected))
            throw fail('ลายเซ็น webhook ไม่ถูกต้อง', 401);
        if (channel.config?.bot?.user_id && context.input.destination !== channel.config.bot.user_id)
            throw fail('Webhook ไม่ตรง OA ของหอพักนี้', 401);
        for (const event of context.input.events || [])
            if (
                event.type === 'message' &&
                event.source?.type === 'user' &&
                event.source?.userId &&
                event.message?.type === 'text'
            )
                await ctx.lineConnection.chatProof(
                    context.params.dormId,
                    event.source.userId,
                    event.message.text,
                );
        for (const event of context.input.events || []) {
            if (event.type !== 'postback' || event.source?.type !== 'user') continue;
            const match = /^appointment:confirm:([1-9][0-9]*)$/.exec(event.postback?.data || '');
            if (!match) continue;
            const dormId = Number(context.params.dormId);
            const result = await ctx.repair.confirmAppointmentFromLine(
                dormId,
                event.source.userId,
                Number(match[1]),
            );
            if (event.replyToken) {
                try {
                    const platform = require('./line-platform.service');
                    const token = await platform.messagingToken(pool, dormId);
                    await axios.post(
                        'https://api.line.me/v2/bot/message/reply',
                        { replyToken: event.replyToken, messages: [{ type: 'text', text: result.message }] },
                        platform.options(token),
                    );
                } catch (error) {
                    console.error('Appointment quick reply response failed:', error.message);
                }
            }
        }
        for (const event of context.input.events || []) {
            if (event.source?.type !== 'user' || !/^U[0-9a-f]{32}$/.test(event.source.userId || '')) continue;
            if (!['follow', 'message'].includes(event.type)) continue;
            const dorm = Number(context.params.dormId),
                user = event.source.userId;
            await model.updateTenantsForHandleWebhook(pool, [user, dorm]);
            if (event.type === 'message' && event.message?.type === 'text')
                await ctx.richMenus.bindFromChat(dorm, user, event.message.text);
            await ctx.richMenus.safeSync(dorm, user, event.type === 'follow');
        }
        return reply(
            {
                ok: true,
            },
            200,
        );
    }
    return { listNotifications, retryNotification, handleWebhook };
};
