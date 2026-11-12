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
    const bcrypt = require('bcryptjs');
    async function inviteStaff(context) {
        const email = String(context.input.email || '')
            .trim()
            .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail('อีเมลไม่ถูกต้อง');
        const permissions = context.input.permissions || {};
        if (Object.entries(permissions).some(([k, v]) => !PERMISSIONS.includes(k) || typeof v !== 'boolean'))
            throw fail('สิทธิ์ไม่ถูกต้อง');
        const token = crypto.randomBytes(32).toString('hex');
        const link = `${publicUrl()}/account.html?action=invite&token=${token}`;
        await tx(pool, async (db) => {
            await model.updateStaffInvitationsForInviteStaff(db, [context.dormId]);
            const settings = (await model.findDormSettingsForInviteStaff(db, [context.dormId])).rows[0];
            if (!settings?.staff_invitation_valid_days) throw fail('กำหนดอายุคำเชิญในการตั้งค่าก่อน');
            const row = (
                await model.insertStaffInvitationsForInviteStaff(db, [
                    context.dormId,
                    context.actor.admin_id,
                    email,
                    hash(token),
                    JSON.stringify(permissions),
                    settings.staff_invitation_valid_days,
                ])
            ).rows[0];
            await audit(db, context, 'staff.invite', 'staff_invitations', row.invitation_id, {
                email,
                permissions,
            });
        });
        return reply(
            {
                message: 'สร้างคำเชิญแล้ว คัดลอกลิงก์ให้เจ้าหน้าที่',
                invitation_url: link,
            },
            200,
        );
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
        try {
            const dormId = parseInt(context.params.dormId);
            const {
                email,
                full_name,
                phone,
                password,
                can_manage_rooms = false,
                can_review_registrations = false,
                can_manage_tenancies = false,
                can_capture_water = true,
                can_capture_electric = true,
                can_record_water = true,
                can_record_electric = true,
                can_review_water = false,
                can_review_electric = false,
                can_manage_bills = false,
                can_verify_payments = false,
                can_manage_repairs = true,
                can_send_notifications = false,
            } = context.input;
            if (!email || !full_name || !password) {
                return reply(
                    {
                        error: 'กรุณากรอกอีเมล ชื่อ-นามสกุล และรหัสผ่าน',
                    },
                    400,
                );
            }
            const normalizedEmail = email.toLowerCase().trim();
            let staffAdminId = null;
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForSaveStaff(client, []);
                    const check = await model.findAdminsForSaveStaff(client, [normalizedEmail]);
                    if (check.rows.length > 0) {
                        if (check.rows[0].role !== 'staff') throw new Error('บัญชีนี้เป็นเจ้าของหอพัก');
                        const linked = await model.findDormMembershipsForSaveStaff(client, [
                            check.rows[0].admin_id,
                            dormId,
                        ]);
                        if (linked.rowCount) throw new Error('เจ้าหน้าที่สังกัดหอพักอื่นอยู่แล้ว');
                        staffAdminId = check.rows[0].admin_id;
                    } else {
                        const hash = await bcrypt.hash(password, 10);
                        const ins = await model.insertAdminsForSaveStaff(client, [
                            normalizedEmail,
                            hash,
                            full_name.trim(),
                            phone || '',
                        ]);
                        staffAdminId = ins.rows[0].admin_id;
                    }
                    await model.insertDormMembershipsForSaveStaff(client, [
                        dormId,
                        staffAdminId,
                        !!can_manage_rooms,
                        !!can_review_registrations,
                        !!can_manage_tenancies,
                        !!can_capture_water,
                        !!can_capture_electric,
                        !!can_record_water,
                        !!can_record_electric,
                        !!can_review_water,
                        !!can_review_electric,
                        !!can_manage_bills,
                        !!can_verify_payments,
                        !!can_manage_repairs,
                        !!can_send_notifications,
                    ]);
                    await model.commitTransactionForSaveStaff(client, []);
                } catch (err) {
                    await model.rollbackTransactionForSaveStaff(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            await ctx.lineMenus.refreshDorm(dormId);
            return reply(
                {
                    message: 'เพิ่มเจ้าหน้าที่และกำหนดสิทธิ์เรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Add staff error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการเพิ่มเจ้าหน้าที่: ' + err.message,
                },
                500,
            );
        }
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
            await ctx.lineMenus.refreshDorm(Number(context.params.dormId));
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
