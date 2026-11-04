'use strict';
const asyncMiddleware = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);
    console.error('Request failed:', error.code || error.message);
    const status = error.status || (error.code === '23505' ? 409 : error.code?.startsWith('23') ? 400 : 500);
    res.status(status).json({
        error: error.code === '23505' ? 'มีรายการซ้ำหรือห้องถูกจองแล้ว กรุณาโหลดข้อมูลใหม่' : error.message,
    });
}
module.exports = { asyncMiddleware, errorHandler };
