'use strict';
module.exports = function (ctx) {
    const { pool } = ctx,
        model = require('../models/line-connection.model'),
        platform = require('./line-platform.service');
    const { fail } = require('../utils/errors'),
        { reply } = require('../utils/response'),
        { encryptSecret } = require('../utils/encryption');
    const { audit } = require('./audit.service'),
        tx = require('../models/transaction'),
        { publicUrl } = require('../config/line');
    const crypto = require('node:crypto'),
        jwt = require('jsonwebtoken'),
        axios = require('axios');
    const proofSecret = crypto.randomBytes(32);
    const digest = (s) => crypto.createHash('sha256').update(s).digest('hex');
    const urls = (id) => ({
        endpoint: publicUrl() + '/liff-app.html?dorm_id=' + id,
        webhook: publicUrl() + '/api/line/webhook/' + id,
    });
    function input(context) {
        const out = {};
        for (const key of [
            'provider_id',
            'channel_id',
            'channel_secret',
            'login_channel_id',
            'login_channel_secret',
            'liff_id',
        ]) {
            out[key] = String(context.input[key] || '').trim();
            if (!out[key] || out[key].length > 256) throw fail('กรอกข้อมูลเชื่อมต่อให้ครบ');
        }
        for (const key of ['provider_id', 'channel_id', 'login_channel_id'])
            if (!/^\d+$/.test(out[key])) throw fail('Provider / Channel ID ต้องเป็นตัวเลข');
        if (!/^\d+-[A-Za-z0-9]+$/.test(out.liff_id)) throw fail('รูปแบบ LIFF ID ไม่ถูกต้อง');
        if (context.input.provider_confirmed !== true)
            throw fail('ยืนยันว่า Messaging API และ LINE Login อยู่ใน Provider เดียวกัน');
        return out;
    }
    async function current(id) {
        const c = await model.get(pool, id);
        if (!c?.is_active || !c.config) throw fail('บันทึกการเชื่อมต่อผ่านตัวช่วยก่อน', 409);
        return c;
    }
    async function preventReplacement(db, id, data, c) {
        if (await model.usedElsewhere(db, id, data.channel_id, data.login_channel_id, data.liff_id))
            throw fail('OA / LINE Login / LIFF นี้ถูกใช้กับหอพักอื่นแล้ว', 409);
        if (
            c &&
            (c.channel_id !== data.channel_id ||
                (c.config && c.config.login_channel_id !== data.login_channel_id)) &&
            (await model.hasUsers(db, id))
        )
            throw fail(
                'หอพักมีข้อมูลผู้เช่าแล้ว ไม่สามารถสลับ OA / LINE Login โดยไม่มีขั้นตอนย้ายบัญชี',
                409,
            );
    }
    async function getStatus(context) {
        const id = context.dormId,
            c = await model.get(pool, id),
            links = urls(id),
            config = c?.config;
        const webhook = await model.event(pool, id, 'line.connection.webhook'),
            pair = await model.event(pool, id, 'line.connection.paired');
        return reply(
            {
                configured: !!(c?.is_active && config),
                legacy: !!(c && !config),
                ready: await model.ready(pool, id, c, publicUrl()),
                ...links,
                connection: c
                    ? {
                          provider_id: c.provider_id,
                          channel_id: c.channel_id,
                          login_channel_id: config?.login_channel_id || '',
                          liff_id: config?.liff_id || '',
                          bot: config?.bot || null,
                      }
                    : null,
                webhook_status:
                    config && webhook?.revision === config.revision
                        ? { active: webhook.active, success: webhook.success, checked_at: webhook.checked_at }
                        : null,
                paired: !!(config && pair?.revision === config.revision),
                liff_url: config ? 'https://liff.line.me/' + config.liff_id + '?dorm_id=' + id : null,
            },
            200,
        );
    }
    async function preview(context) {
        const data = input(context);
        await preventReplacement(pool, context.dormId, data, await model.get(pool, context.dormId));
        const checked = await platform.inspect(data);
        if (checked.endpoint !== urls(context.dormId).endpoint)
            throw fail('LIFF Endpoint URL ต้องเป็น ' + urls(context.dormId).endpoint);
        const verification_token = jwt.sign(
            {
                purpose: 'line-setup',
                dorm_id: context.dormId,
                admin_id: context.actor.admin_id,
                hash: digest(JSON.stringify(data)),
                checked,
            },
            proofSecret,
            { expiresIn: '10m' },
        );
        return reply(
            {
                bot: checked.bot,
                endpoint: checked.endpoint,
                verification_token,
                message: 'ตรวจ OA และ LIFF ผ่าน กรุณายืนยันชื่อ OA ก่อนบันทึก',
            },
            200,
        );
    }
    async function save(context) {
        const data = input(context);
        let proof;
        try {
            proof = jwt.verify(context.input.verification_token, proofSecret);
        } catch {
            throw fail('ผลตรวจหมดอายุ กรุณาตรวจข้อมูลใหม่');
        }
        if (
            proof.purpose !== 'line-setup' ||
            proof.dorm_id !== context.dormId ||
            proof.admin_id !== context.actor.admin_id ||
            proof.hash !== digest(JSON.stringify(data))
        )
            throw fail('ข้อมูลเปลี่ยนหลังตรวจ กรุณาตรวจใหม่');
        if (context.input.confirm_bot !== true) throw fail('ยืนยันว่า OA ที่แสดงเป็นของหอพักนี้ก่อน');
        await tx(pool, async (db) => {
            await model.lock(db, context.dormId);
            await preventReplacement(db, context.dormId, data, await model.get(db, context.dormId));
            const previous = await model.get(db, context.dormId);
            const revision =
                previous?.config &&
                previous.channel_id === data.channel_id &&
                previous.provider_id === data.provider_id &&
                previous.config.login_channel_id === data.login_channel_id &&
                previous.config.liff_id === data.liff_id &&
                previous.config.endpoint === proof.checked.endpoint &&
                previous.config.bot.user_id === proof.checked.bot.user_id
                    ? previous.config.revision
                    : crypto.randomUUID();
            const encrypted = encryptSecret(data.channel_secret);
            if (!/^[a-f0-9]{32}:[a-f0-9]+$/.test(encrypted))
                throw fail('เข้ารหัสข้อมูลเชื่อมต่อไม่สำเร็จ', 500);
            await model.save(db, context.dormId, data.provider_id, data.channel_id, encrypted);
            await audit(db, context, 'line.connection.save', 'dorms', context.dormId, {
                channel_id: data.channel_id,
                login_channel_id: data.login_channel_id,
                liff_id: data.liff_id,
                endpoint: proof.checked.endpoint,
                bot: proof.checked.bot,
                revision,
                token_mode: 'automatic',
            });
        });
        return reply({ message: 'บันทึก OA ของหอพักนี้แล้ว ต่อไปตั้ง Webhook และทดสอบบัญชี' }, 200);
    }
    async function configureWebhook(context) {
        const c = await current(context.dormId),
            endpoint = urls(context.dormId).webhook,
            token = await platform.messagingToken(pool, context.dormId, { allowIncomplete: true });
        let old;
        try {
            old = (
                await axios.get(
                    'https://api.line.me/v2/bot/channel/webhook/endpoint',
                    platform.options(token),
                )
            ).data;
        } catch {
            throw fail('ตรวจ Webhook เดิมไม่สำเร็จ', 502);
        }
        if (old.endpoint && old.endpoint !== endpoint && context.input.replace_existing !== true)
            return reply(
                {
                    requires_confirmation: true,
                    existing_endpoint: old.endpoint,
                    new_endpoint: endpoint,
                    message: 'OA นี้มี Webhook เดิม ต้องยืนยันเปลี่ยนก่อน',
                },
                409,
            );
        try {
            await axios.put(
                'https://api.line.me/v2/bot/channel/webhook/endpoint',
                { endpoint },
                platform.options(token),
            );
        } catch {
            throw fail('ตั้ง Webhook ไม่สำเร็จ', 502);
        }
        return checkWebhook(context);
    }
    async function checkWebhook(context) {
        const c = await current(context.dormId),
            token = await platform.messagingToken(pool, context.dormId, { allowIncomplete: true }),
            expected = urls(context.dormId).webhook;
        let state, result;
        try {
            state = (
                await axios.get(
                    'https://api.line.me/v2/bot/channel/webhook/endpoint',
                    platform.options(token),
                )
            ).data;
            if (state.endpoint !== expected) throw Error('endpoint mismatch');
            result = (
                await axios.post(
                    'https://api.line.me/v2/bot/channel/webhook/test',
                    { endpoint: expected },
                    platform.options(token),
                )
            ).data;
        } catch {
            await audit(pool, context, 'line.connection.webhook', 'dorms', context.dormId, {
                revision: c.config.revision,
                endpoint: expected,
                active: false,
                success: false,
                checked_at: new Date().toISOString(),
            });
            throw fail('ทดสอบ Webhook ไม่ผ่าน ตรวจโดเมน HTTPS และเปิดเซิร์ฟเวอร์ไว้', 502);
        }
        await audit(pool, context, 'line.connection.webhook', 'dorms', context.dormId, {
            revision: c.config.revision,
            endpoint: expected,
            active: state.active === true,
            success: result.success === true,
            checked_at: new Date().toISOString(),
        });
        return reply(
            {
                active: state.active === true,
                success: result.success === true,
                message:
                    result.success !== true
                        ? 'LINE ติดต่อ Webhook ไม่สำเร็จ'
                        : state.active
                          ? 'Webhook พร้อมใช้งาน'
                          : 'URL ถูกต้องแล้ว กรุณาเปิด Use webhook ใน LINE Developers แล้วตรวจอีกครั้ง',
            },
            200,
        );
    }
    async function challenge(context) {
        const c = await current(context.dormId),
            code = crypto.randomBytes(16).toString('hex');
        await audit(pool, context, 'line.connection.challenge', 'dorms', context.dormId, {
            revision: c.config.revision,
            hash: digest(code),
            expires_at: Date.now() + 10 * 60 * 1000,
        });
        return reply(
            {
                code,
                message: 'CONNECT ' + code,
                expires_in: 600,
                url:
                    'https://liff.line.me/' +
                    c.config.liff_id +
                    '?dorm_id=' +
                    context.dormId +
                    '&connection_test=' +
                    code,
                basic_id: c.config.bot.basic_id,
            },
            200,
        );
    }
    async function validChallenge(id, code) {
        if (!/^[0-9a-f]{32}$/.test(code || '')) throw fail('รหัสทดสอบไม่ถูกต้อง');
        const c = await current(id),
            challenge = await model.event(pool, id, 'line.connection.challenge');
        if (
            !challenge ||
            challenge.revision !== c.config.revision ||
            challenge.expires_at < Date.now() ||
            challenge.hash !== digest(code)
        )
            throw fail('รหัสทดสอบหมดอายุ กรุณาสร้างรหัสใหม่');
        return { c, challenge };
    }
    async function maybePair(context, hash) {
        const login = await model.event(pool, context.dormId, 'line.connection.login-proof'),
            chat = await model.event(pool, context.dormId, 'line.connection.chat-proof'),
            c = await current(context.dormId),
            challenge = await model.event(pool, context.dormId, 'line.connection.challenge');
        if (!challenge || challenge.expires_at < Date.now() || challenge.hash !== hash) return false;
        if (
            login?.hash === hash &&
            chat?.hash === hash &&
            login.user_id === chat.user_id &&
            login.revision === c.config.revision &&
            chat.revision === c.config.revision
        ) {
            await audit(pool, context, 'line.connection.paired', 'dorms', context.dormId, {
                revision: c.config.revision,
                checked_at: new Date().toISOString(),
            });
            return true;
        }
        return false;
    }
    async function loginProof(context) {
        const { c, challenge } = await validChallenge(context.lineDormId, context.input.code);
        const ownerContext = { dormId: context.lineDormId, system: true };
        // Verified LINE callbacks are system events, not actions attributed to an arbitrary tenant.

        await audit(pool, ownerContext, 'line.connection.login-proof', 'dorms', context.lineDormId, {
            revision: c.config.revision,
            hash: challenge.hash,
            user_id: context.lineUserId,
        });
        const paired = await maybePair(ownerContext, challenge.hash);
        return reply(
            {
                paired,
                message: paired
                    ? 'ยืนยันว่า LIFF กับ OA ใช้บัญชีเดียวกันได้แล้ว'
                    : 'ยืนยัน LINE Login แล้ว กรุณาส่งรหัส CONNECT ไปที่ OA ของหอพักด้วยบัญชี LINE เดียวกัน',
            },
            200,
        );
    }
    async function chatProof(id, user, text) {
        const match = /^CONNECT ([0-9a-f]{32})$/.exec(text || '');
        if (!match) return;
        let checked;
        try {
            checked = await validChallenge(Number(id), match[1]);
        } catch {
            return;
        }
        const context = { dormId: Number(id), system: true };
        await audit(pool, context, 'line.connection.chat-proof', 'dorms', Number(id), {
            revision: checked.c.config.revision,
            hash: checked.challenge.hash,
            user_id: user,
        });
        await maybePair(context, checked.challenge.hash);
    }
    return { getStatus, preview, save, configureWebhook, checkWebhook, challenge, loginProof, chatProof };
};
