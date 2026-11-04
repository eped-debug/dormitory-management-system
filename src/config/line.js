'use strict';
const { fail } = require('../utils/errors');
async function lineConfig(dormId, pool) {
    const model = require('../models/line-connection.model');
    const connection = await model.get(pool, dormId);
    const configured = connection?.is_active && connection.config;
    return {
        liff_id: configured ? connection.config.liff_id : '',
        login_channel_id: configured ? connection.config.login_channel_id : '',
        ready: configured ? await model.ready(pool, dormId, connection, publicUrl()) : false,
    };
}
function publicUrl() {
    const url = new URL(process.env.BASE_URL || 'http://localhost:3000');
    if (url.protocol !== 'https:') throw fail('ตั้ง BASE_URL เป็น HTTPS ของ ngrok ปัจจุบันก่อนส่ง LINE');
    return url.origin;
}
module.exports = { lineConfig, publicUrl };
