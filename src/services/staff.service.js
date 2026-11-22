'use strict';
module.exports = function createStaffService(ctx) {
    const { fail } = require('../utils/errors');
    const { PERMISSIONS } = require('../config/permissions');
    const crypto = require('node:crypto');
    const { publicUrl } = require('../config/line');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/staff.model');
    const { hash } = require('../utils/token');
    const { audit } = require('./audit.service');
    const { reply } = require('../utils/response');
    async function inviteStaff() {
        throw fail('ใช้การค้นหาคำขอสมัครด้วยชื่อและเบอร์โทรแทนคำเชิญ', 410);
    }

    async function createPasswordReset(context) {
        const member = (
            await model.findDormMembershipsForCreatePasswordReset(pool, [
                context.params.membershipId,
                context.dormId,
            ])
        ).rows[0];
        if (!member) throw fail('ไม่พบเจ้าหน้าที่', 404);
        const token = crypto.randomBytes(32).toString('hex');
        const link = `${publicUrl()}/account.html?action=reset&token=${token}`;
        await tx(pool, async (db) => {
            await model.updatePasswordResetTokensForCreatePasswordReset(db, [member.admin_id]);
            await model.insertPasswordResetTokensForCreatePasswordReset(db, [member.admin_id, hash(token)]);
            await audit(db, context, 'staff.password_reset', 'admins', member.admin_id, {});
        });
        return reply(
            {
                reset_url: link,
                message: 'ลิงก์ตั้งรหัสผ่านใช้ได้ครั้งเดียว ภายใน 30 นาที',
            },
            200,
        );
    }

    async function listStaff(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let staffList = [];
            {
                const result = await model.findDormMembershipsForListStaff(pool, [dormId]);
                staffList = result.rows;
            }
            return reply(
                {
                    staff: staffList,
                },
                200,
            );
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                500,
            );
        }
    }

    async function saveStaff(context) {
        const id = Number(context.input.membership_id);
        if (!Number.isInteger(id) || id < 1)
            throw fail('เลือกเจ้าหน้าที่ที่อนุมัติแล้วเพื่อแก้ไขสิทธิ์ ไม่สามารถสร้างบัญชีแทนเจ้าหน้าที่ได้');
        const permissions = context.input.permissions || {};
        if (Object.entries(permissions).some(([k, v]) => !PERMISSIONS.includes(k) || typeof v !== 'boolean'))
            throw fail('สิทธิ์ไม่ถูกต้อง');
        if (context.input.is_active !== false && !Object.values(permissions).some((v) => v === true))
            throw fail('เลือกสิทธิ์อย่างน้อยหนึ่งรายการ หรือระงับเจ้าหน้าที่');
        await tx(pool, async (db) => {
            const member = await db.query(
                'SELECT membership_id FROM dorm_memberships WHERE membership_id=$1 AND dorm_id=$2 FOR UPDATE',
                [id, context.dormId],
            );
            if (!member.rowCount) throw fail('ไม่พบเจ้าหน้าที่ในหอพักนี้', 404);
            if (typeof context.input.is_active === 'boolean')
                await db.query(
                    'UPDATE dorm_memberships SET is_active=$1 WHERE membership_id=$2 AND dorm_id=$3',
                    [context.input.is_active, id, context.dormId],
                );
            await require('../models/permission-rows').setPermissions(
                db,
                'dorm_membership_permissions',
                'membership_id',
                id,
                permissions,
            );
            await audit(db, context, 'staff.permissions', 'dorm_memberships', id, { permissions });
        });
        return reply({ message: 'บันทึกสิทธิ์เจ้าหน้าที่แล้ว' }, 200);
    }

    async function disableStaff(context) {
        try {
            const memId = parseInt(context.params.membershipId);
            {
                await model.updateDormMembershipsForDisableStaff(pool, [
                    memId,
                    parseInt(context.params.dormId),
                ]);
            }
            return reply(
                {
                    message: 'ระงับการเข้าถึงของเจ้าหน้าที่เรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                500,
            );
        }
    }
    return { inviteStaff, createPasswordReset, listStaff, saveStaff, disableStaff };
};
