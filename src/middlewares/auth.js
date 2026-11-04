'use strict';
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
function authMiddleware(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        return res.status(401).json({
            error: 'กรุณาเข้าสู่ระบบก่อนทำรายการ',
        });
    }
    const token = authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({
            error: 'รูปแบบ Token ไม่ถูกต้อง',
        });
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(403).json({
            error: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่',
        });
    }
}
module.exports = { authMiddleware };
