'use strict';
const axios = require('axios');
const { lineConfig } = require('../config/line');
const { fail } = require('../utils/errors');
async function verifyAccessToken(token, dormId, pool) {
    const config = await lineConfig(dormId, pool);
    if (!config.login_channel_id) throw fail('เจ้าของหอพักยังไม่ได้เชื่อม LINE Login ผ่านตัวช่วย', 503);
    if (!token) throw fail('กรุณาเข้าสู่ระบบ LINE ใหม่', 401);
    try {
        const verified = (
            await axios.get('https://api.line.me/oauth2/v2.1/verify', {
                params: { access_token: token },
                timeout: 10000,
            })
        ).data;
        if (String(verified.client_id) !== config.login_channel_id || verified.expires_in <= 0)
            throw new Error('Channel mismatch');
        return (
            await axios.get('https://api.line.me/v2/profile', {
                headers: { Authorization: 'Bearer ' + token },
                timeout: 10000,
            })
        ).data.userId;
    } catch {
        throw fail('ยืนยันบัญชี LINE ไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401);
    }
}
module.exports = { verifyAccessToken };
