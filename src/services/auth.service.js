'use strict';
module.exports = function createAuthService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/auth.model');
    const { hash } = require('../utils/token');
    const bcrypt = require('bcryptjs');
    const { reply } = require('../utils/response');
    const { generateToken } = require('../utils/token');
    async function acceptStaffInvitation() {
        throw fail('ยกเลิกคำเชิญแล้ว กรุณาสมัครเจ้าหน้าที่ผ่านหน้าเว็บไซต์', 410);
    }

    async function completePasswordReset(context) {
        if (String(context.input.password || '').length < 8) throw fail('รหัสผ่านอย่างน้อย 8 ตัว');
        await tx(pool, async (db) => {
            const token = (
                await model.findPasswordResetTokensForCompletePasswordReset(db, [
                    hash(String(context.input.token || '')),
                ])
            ).rows[0];
            if (!token) throw fail('ลิงก์ไม่ถูกต้องหรือหมดอายุ');
            await model.updateAdminsForCompletePasswordReset(db, [
                await bcrypt.hash(context.input.password, 12),
                token.admin_id,
            ]);
            await model.updatePasswordResetTokensForCompletePasswordReset(db, [token.reset_token_id]);
        });
        return reply(
            {
                message: 'เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่',
            },
            200,
        );
    }

    async function registerOwner(context) {
        try {
            const { full_name, email, phone, password, confirm_password } = context.input;
            if (!full_name || !email || !phone || !password || !confirm_password) {
                return reply(
                    {
                        error: 'กรุณากรอกข้อมูลให้ครบถ้วนทุกช่อง',
                    },
                    400,
                );
            }
            if (password !== confirm_password) {
                return reply(
                    {
                        error: 'รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน กรุณาตรวจสอบอีกครั้ง',
                    },
                    400,
                );
            }
            if (password.length < 6) {
                return reply(
                    {
                        error: 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร',
                    },
                    400,
                );
            }
            const normalizedEmail = email.toLowerCase().trim();
            {
                const check = await model.findAdminsForRegisterOwner(pool, [normalizedEmail]);
                if (check.rows.length > 0) {
                    return reply(
                        {
                            error: 'อีเมลนี้มีผู้ลงทะเบียนในระบบแล้ว',
                        },
                        400,
                    );
                }
                const password_hash = await bcrypt.hash(password, 10);
                const insert = await model.insertAdminsForRegisterOwner(pool, [
                    full_name.trim(),
                    normalizedEmail,
                    phone.trim(),
                    password_hash,
                ]);
                const admin = insert.rows[0];
                const token = generateToken(admin);
                return reply(
                    {
                        message: 'ลงทะเบียนสำเร็จ',
                        token,
                        admin,
                    },
                    200,
                );
            }
        } catch (err) {
            console.error('Register error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการลงทะเบียน: ' + err.message,
                },
                500,
            );
        }
    }

    async function login(context) {
        try {
            const { email, password } = context.input;
            if (!email || !password) {
                return reply(
                    {
                        error: 'กรุณากรอกอีเมลและรหัสผ่าน',
                    },
                    400,
                );
            }
            const normalizedEmail = email.toLowerCase().trim();
            let admin = null;
            {
                const result = await model.findAdminsForLogin(pool, [normalizedEmail]);
                if (result.rows.length === 0) {
                    return reply(
                        {
                            error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
                        },
                        400,
                    );
                }
                admin = result.rows[0];
            }
            const isMatch = await bcrypt.compare(password, admin.password_hash);
            if (!isMatch) {
                return reply(
                    {
                        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
                    },
                    400,
                );
            }
            const token = generateToken(admin);
            return reply(
                {
                    message: 'เข้าสู่ระบบสำเร็จ',
                    token,
                    admin: {
                        role: admin.role,
                        admin_id: admin.admin_id,
                        full_name: admin.full_name,
                        email: admin.email,
                        phone: admin.phone,
                    },
                },
                200,
            );
        } catch (err) {
            console.error('Login error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ',
                },
                500,
            );
        }
    }

    async function getCurrentAdmin(context) {
        try {
            const admin_id = context.actor.admin_id;
            let admin = null;
            {
                const result = await model.findAdminsForGetCurrentAdmin(pool, [admin_id]);
                if (result.rows.length > 0) admin = result.rows[0];
            }
            if (!admin) {
                return reply(
                    {
                        error: 'ไม่พบข้อมูลผู้ใช้',
                    },
                    404,
                );
            }
            return reply(
                {
                    admin,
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
    return { acceptStaffInvitation, completePasswordReset, registerOwner, login, getCurrentAdmin };
};
