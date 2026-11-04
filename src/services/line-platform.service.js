'use strict';
const axios = require('axios');
const crypto = require('node:crypto');
const { fail } = require('../utils/errors');
const model = require('../models/line-connection.model');
const { decryptSecret } = require('../utils/encryption');
const cache = new Map();
async function issueToken(id, secret) {
    const key = crypto
        .createHash('sha256')
        .update(id + ':' + secret)
        .digest('hex');
    const cached = cache.get(key);
    if (cached?.until > Date.now()) return cached.token;
    try {
        const { data } = await axios.post(
            'https://api.line.me/oauth2/v3/token',
            new URLSearchParams({
                grant_type: 'client_credentials',
                client_id: id,
                client_secret: secret,
            }).toString(),
            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 },
        );
        if (!data.access_token || !(data.expires_in > 60)) throw Error('Invalid token response');
        if (cache.size > 500) cache.clear();
        cache.set(key, {
            token: data.access_token,
            until: Date.now() + (Math.min(data.expires_in, 900) - 60) * 1000,
        });
        return data.access_token;
    } catch {
        throw fail('LINE ไม่ยอมรับ Channel ID / Channel secret กรุณาตรวจว่าคัดลอกจาก Channel เดียวกัน', 400);
    }
}
const options = (token) => ({ headers: { Authorization: 'Bearer ' + token }, timeout: 10000 });
async function inspect(input) {
    const messaging = await issueToken(input.channel_id, input.channel_secret);
    let bot;
    try {
        bot = (await axios.get('https://api.line.me/v2/bot/info', options(messaging))).data;
    } catch {
        throw fail('ดึงข้อมูล OA ไม่สำเร็จ ตรวจว่าเป็น Messaging API Channel');
    }
    if (!/^U[0-9a-f]{32}$/.test(bot.userId || '')) throw fail('LINE ตอบข้อมูล OA ไม่ครบ');
    const login = await issueToken(input.login_channel_id, input.login_channel_secret);
    let apps;
    try {
        apps = (await axios.get('https://api.line.me/liff/v1/apps', options(login))).data.apps;
    } catch {
        throw fail('ตรวจ LIFF ไม่สำเร็จ กรุณาตรวจ LINE Login Channel และ secret');
    }
    const app = apps?.find((a) => a.liffId === input.liff_id);
    if (!app) throw fail('LIFF ID ไม่ได้อยู่ใน LINE Login Channel ที่ระบุ');
    if (!app.scope?.includes('profile')) throw fail('เปิด scope profile ในการตั้งค่า LIFF ก่อน');
    return {
        bot: { user_id: bot.userId, basic_id: bot.basicId || '', name: bot.displayName || '' },
        endpoint: app.view?.url || '',
    };
}
async function messagingToken(db, id, { allowIncomplete = false } = {}) {
    const channel = await model.get(db, id);
    if (!channel?.is_active) throw fail('ยังไม่ได้เชื่อมต่อ LINE OA ของหอพักนี้', 503);
    if (channel.config) {
        if (!allowIncomplete && !(await model.ready(db, id, channel, require('../config/line').publicUrl())))
            throw fail('เชื่อมต่อ LINE ยังไม่ครบ กรุณาทดสอบ Webhook และบัญชีผ่านตัวช่วย', 503);
        return issueToken(channel.channel_id, decryptSecret(channel.channel_secret_encrypted));
    }
    // Only an existing OA-specific token is usable while its owner completes onboarding; no central token.
    return decryptSecret(channel.access_token_encrypted);
}
module.exports = { issueToken, inspect, messagingToken, options };
