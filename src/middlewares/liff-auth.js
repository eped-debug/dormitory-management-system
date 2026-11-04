'use strict';
const { asyncMiddleware } = require('./errors');
const { verifyAccessToken } = require('../services/line-identity.service');
const { fail } = require('../utils/errors');
module.exports = ({ pool }) =>
    asyncMiddleware(async (req, res, next) => {
        if (req.path.startsWith('/dorm-info/')) return next();
        const dormId = Number(req.query.dorm_id || req.body.dorm_id || req.headers['x-dorm-id']);
        if (!Number.isInteger(dormId) || dormId < 1) throw fail('กรุณาระบุหอพัก');
        const userId = await verifyAccessToken(
            (req.headers.authorization || '').replace(/^Bearer /, ''),
            dormId,
            pool,
        );
        if (
            req.path !== '/connection-proof' &&
            !(await require('../config/line').lineConfig(dormId, pool)).ready
        )
            throw fail('หอพักยังเชื่อมต่อ LINE ไม่ครบ กรุณาติดต่อเจ้าของหอพัก', 503);
        req.lineUserId = userId;
        req.lineDormId = dormId;
        req.query.liff_user_id = userId;
        req.query.dorm_id = String(dormId);
        req.body.liff_user_id = userId;
        req.body.dorm_id = dormId;
        next();
    });
