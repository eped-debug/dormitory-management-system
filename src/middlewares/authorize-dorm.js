'use strict';
const { asyncMiddleware } = require('./errors');
module.exports = (ctx) => {
    const jwt = require('jsonwebtoken');
    const { JWT_SECRET } = require('../config/env');
    const { fail } = require('../utils/errors');
    const model = require('../models/authorize-dorm.model');
    const { pool } = ctx;
    const middleware = async (req, res, next) => {
        const p = req.path;
        if (
            p.startsWith('/auth/') ||
            p.startsWith('/liff/') ||
            p.startsWith('/line/webhook/') ||
            p === '/health'
        )
            return next();
        let actor;
        try {
            actor = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), JWT_SECRET);
        } catch {
            throw fail('กรุณาเข้าสู่ระบบ', 401);
        }
        const admin = (await model.findAdminsForAuthorizedorm(pool, [actor.admin_id])).rows[0];
        if (!admin) throw fail('บัญชีถูกระงับ', 403);
        req.user = admin;
        let dormId = p.match(/^\/dormitories\/(\d+)/)?.[1];
        const object = p.match(
            /^\/(rooms|room-types|registrations|tenancies|meters|invoices|payments|issues|document-requirements)\/(\d+)/,
        );
        if (!dormId && object) {
            dormId = (await model.resolveDorm(pool, object[1], [object[2]])).rows[0]?.dorm_id;
            if (!dormId) throw fail('ไม่พบรายการ', 404);
        }
        if (p === '/dormitories/wizard' && admin.role !== 'owner') throw fail('เฉพาะเจ้าของหอพัก', 403);
        if (dormId) {
            const dorm = (await model.findDormsForAuthorizedorm(pool, [dormId])).rows[0];
            if (!dorm) throw fail('ไม่พบหอพัก', 404);
            const owner = dorm.owner_admin_id === admin.admin_id && admin.role === 'owner';
            const member = (await model.findDormMembershipsForAuthorizedorm(pool, [dormId, admin.admin_id]))
                .rows[0];
            if (!owner && !member) throw fail('ไม่มีสิทธิ์เข้าถึงหอพักนี้', 403);
            if (!owner) {
                let permission;
                if (
                    /line-connection|settings|common-rates|staff|room-types|document-requirements|policies|announcements|charge-types|meter-permissions/.test(
                        p,
                    ) ||
                    (req.method !== 'GET' && /^\/dormitories\/\d+$/.test(p))
                )
                    throw fail('เฉพาะเจ้าของหอพัก', 403);
                if (/send.*line|notifications/.test(p)) permission = 'can_send_notifications';
                else if (/invoices/.test(p)) {
                    if ((req.method === 'GET' || /save-image/.test(p)) && member.can_send_notifications)
                        permission = 'can_send_notifications';
                    else permission = 'can_manage_bills';
                } else if (/payments/.test(p)) permission = 'can_verify_payments';
                else if (/issues|issue-requests/.test(p)) permission = 'can_manage_repairs';
                else if (/registrations/.test(p)) permission = 'can_review_registrations';
                else if (/tenants|tenancies/.test(p)) permission = 'can_manage_tenancies';
                else if (/meters|meter-photos/.test(p)) {
                    if (object) {
                        const reading = (await model.findMeterReadingsForAuthorizedorm(pool, [object[2]]))
                            .rows[0];
                        if (!reading) throw fail('ไม่พบรายการมิเตอร์', 404);
                        permission = 'can_review_' + reading.utility_type;
                    } else {
                        // Match the service's GET default; never trust a GET body to choose permission scope.
                        const utility =
                            req.method === 'GET'
                                ? req.query.utility_type || 'electric'
                                : req.body.utility_type;
                        if (!['water', 'electric'].includes(utility))
                            throw fail('กรุณาเลือกประเภทมิเตอร์น้ำหรือไฟฟ้า', 400);
                        const actions =
                            req.method === 'GET'
                                ? ['capture', 'record', 'review']
                                : /meter-photos/.test(p)
                                  ? ['capture']
                                  : ['record', 'review'];
                        if (!actions.some((action) => member['can_' + action + '_' + utility]))
                            throw fail(
                                req.method === 'GET'
                                    ? 'ไม่มีสิทธิ์ดูมิเตอร์ประเภทนี้'
                                    : 'ไม่มีสิทธิ์บันทึกหรือตรวจมิเตอร์ประเภทนี้',
                                403,
                            );
                    }
                } else if (/rooms/.test(p)) permission = 'can_manage_rooms';
                if (permission && !member[permission]) throw fail('ไม่ได้รับสิทธิ์สำหรับรายการนี้', 403);
            }
            req.dormId = Number(dormId);
        }
        next();
    };
    return asyncMiddleware(middleware);
};
