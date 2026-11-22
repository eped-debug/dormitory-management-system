'use strict';
module.exports = ({ pool }) => {
    const model = require('../models/staff-registration.model');
    const tx = require('../models/transaction');
    const { fail } = require('../utils/errors');
    const { reply } = require('../utils/response');
    const { generateToken } = require('../utils/token');
    const { PERMISSIONS } = require('../config/permissions');
    const { audit } = require('./audit.service');
    const phone = (value) => String(value || '').replace(/[\s()-]/g, '');
    async function register(context) {
        const b = context.input;
        if (b.dorm_id !== undefined)
            throw fail('สมัครเจ้าหน้าที่โดยไม่เลือกหอพัก เจ้าของจะเป็นผู้อนุมัติภายหลัง');
        const fullName = typeof b.full_name === 'string' ? b.full_name.trim() : '';
        const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
        const number = phone(b.phone);
        if (
            fullName.length < 2 ||
            fullName.length > 150 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            email.length > 255 ||
            !/^0\d{8,9}$/.test(number) ||
            typeof b.password !== 'string' ||
            b.password.length < 8 ||
            Buffer.byteLength(b.password) > 72
        )
            throw fail('กรอกชื่อ อีเมล เบอร์โทร และรหัสผ่านอย่างน้อย 8 ตัวให้ถูกต้อง');
        let admin, registration;
        try {
            const password = await require('bcryptjs').hash(b.password, 12);
            await tx(pool, async (db) => {
                admin = (await model.createAccount(db, [fullName, email, number, password])).rows[0];
                registration = (await model.createPending(db, admin.admin_id)).rows[0];
            });
        } catch (error) {
            if (error.code === '23505') throw fail('อีเมลนี้มีบัญชีแล้ว กรุณาเข้าสู่ระบบ', 409);
            throw error;
        }
        return reply(
            {
                message: 'สมัครเจ้าหน้าที่แล้ว รอเจ้าของค้นหาด้วยชื่อและเบอร์โทรเพื่ออนุมัติ',
                token: generateToken(admin),
                admin,
                registration,
            },
            201,
        );
    }
    async function status(context) {
        if (!(await model.activeApplicant(pool, context.actor.admin_id)).rowCount)
            throw fail('สำหรับบัญชีเจ้าหน้าที่เท่านั้น', 403);
        return reply(
            { registration: (await model.status(pool, context.actor.admin_id)).rows[0] || null },
            200,
        );
    }
    async function resubmit(context) {
        if (!(await model.activeApplicant(pool, context.actor.admin_id)).rowCount)
            throw fail('สำหรับบัญชีเจ้าหน้าที่เท่านั้น', 403);
        await tx(pool, async (db) => {
            if (!(await model.lockApplicant(db, context.actor.admin_id)).rowCount)
                throw fail('บัญชีไม่พร้อมใช้งาน', 403);
            if ((await model.existingMembership(db, context.actor.admin_id)).rowCount)
                throw fail('บัญชีสังกัดหอพักแล้ว', 409);
            const last = (await model.status(db, context.actor.admin_id)).rows[0];
            if (last?.status === 'pending') throw fail('มีคำขอรออนุมัติอยู่แล้ว', 409);
            await model.createPending(db, context.actor.admin_id);
        });
        return reply({ message: 'ส่งคำขอใหม่แล้ว รอเจ้าของอนุมัติ' }, 200);
    }
    async function search(context) {
        const name = typeof context.input.full_name === 'string' ? context.input.full_name.trim() : '';
        const number = phone(context.input.phone);
        if (name.length < 2 || !/^0\d{8,9}$/.test(number))
            throw fail('กรอกชื่อ-นามสกุลและเบอร์โทรของเจ้าหน้าที่ให้ครบ');
        return reply({ registrations: (await model.search(pool, [number, name])).rows }, 200);
    }
    async function review(context) {
        const b = context.input;
        if (!['approve', 'reject'].includes(b.decision)) throw fail('เลือกอนุมัติหรือไม่อนุมัติ');
        const permissions = b.permissions || {};
        if (Object.entries(permissions).some(([k, v]) => !PERMISSIONS.includes(k) || typeof v !== 'boolean'))
            throw fail('สิทธิ์ไม่ถูกต้อง');
        if (b.decision === 'approve' && !Object.values(permissions).some((v) => v === true))
            throw fail('เลือกสิทธิ์อย่างน้อยหนึ่งรายการ');
        if (b.decision === 'reject' && (typeof b.reason !== 'string' || !b.reason.trim()))
            throw fail('ระบุเหตุผลที่ไม่อนุมัติ');
        await tx(pool, async (db) => {
            const registration = (await model.lock(db, context.params.registrationId)).rows[0];
            if (!registration) throw fail('ไม่พบคำขอสมัครเจ้าหน้าที่', 404);
            if (registration.status !== 'pending') throw fail('คำขอนี้ถูกพิจารณาแล้ว', 409);
            if ((await model.existingMembership(db, registration.admin_id)).rowCount)
                throw fail('เจ้าหน้าที่สังกัดหอพักแล้ว ไม่สามารถย้ายด้วยการอนุมัติซ้ำ', 409);
            let membership = null;
            if (b.decision === 'approve') {
                membership = (await model.createMembership(db, [context.dormId, registration.admin_id]))
                    .rows[0].membership_id;
                await require('../models/permission-rows').setPermissions(
                    db,
                    'dorm_membership_permissions',
                    'membership_id',
                    membership,
                    permissions,
                );
            }
            await model.review(db, [
                b.decision === 'approve' ? 'approved' : 'rejected',
                context.dormId,
                membership,
                context.actor.admin_id,
                b.decision === 'reject' ? b.reason.trim() : null,
                registration.registration_id,
            ]);
            await audit(
                db,
                context,
                'staff.registration.' + b.decision,
                'staff_registrations',
                registration.registration_id,
                { admin_id: registration.admin_id, membership_id: membership, permissions },
                b.reason || null,
            );
        });
        return reply(
            {
                message:
                    b.decision === 'approve'
                        ? 'อนุมัติเจ้าหน้าที่และกำหนดสิทธิ์แล้ว'
                        : 'บันทึกผลไม่อนุมัติแล้ว',
            },
            200,
        );
    }
    return { register, status, resubmit, search, review };
};
