'use strict';
module.exports = function createTenantService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/tenant.model');
    const { reply } = require('../utils/response');
    const { audit } = require('./audit.service');
    async function returnRegistrationDocuments(context) {
        const reason = context.input.reason?.trim();
        if (!reason) throw fail('กรุณาระบุเหตุผล');
        let registrationJob;
        await tx(pool, async (db) => {
            const reg = (
                await model.findTenantRegistrationsForReturnRegistrationDocuments(db, [context.params.id])
            ).rows[0];
            if (!reg || reg.status !== 'pending') throw fail('คำขอนี้ไม่ได้รอการตรวจสอบ');
            await model.updateTenantRegistrationsForReturnRegistrationDocuments(db, [
                reason,
                reg.registration_id,
            ]);
            await model.updateTenantRegistrationDocumentsForReturnRegistrationDocuments(db, [
                context.actor.admin_id,
                reason,
                reg.registration_id,
            ]);
            registrationJob = await ctx.registrationNotifications.enqueue(
                db,
                context,
                reg,
                'needs_correction',
                reason,
            );
        });
        const notification = registrationJob
            ? await ctx.registrationNotifications.deliverSafely(registrationJob)
            : null;
        return reply(
            {
                message: notification?.sent
                    ? 'ตีกลับเอกสารและส่งแจ้งเตือนทาง LINE แล้ว'
                    : 'ตีกลับเอกสารแล้ว ระบบจะลองส่งแจ้งเตือนทาง LINE อีกครั้ง',
                notification,
            },
            200,
        );
    }

    async function moveTenant(context) {
        await tx(pool, async (db) => {
            const stay = (await model.findTenanciesForMoveTenant(db, [context.params.id])).rows[0];
            if (!stay || stay.ended_at) throw fail('ไม่พบการเข้าพักที่ใช้งาน');
            const rooms = (
                await model.findRoomsForMoveTenant(db, [[stay.room_id, Number(context.input.room_id)]])
            ).rows;
            const room = rooms.find((r) => r.room_id === Number(context.input.room_id));
            if (!room || room.dorm_id !== context.dormId || room.status !== 'vacant')
                throw fail('ห้องปลายทางไม่ว่าง');
            const rent = (await model.findRoomTypePricesForMoveTenant(db, [room.room_type_id])).rows[0];
            if (!rent) throw fail('ยังไม่ได้กำหนดราคาห้องปลายทาง');
            await model.updateTenanciesForMoveTenant(db, [stay.tenancy_id]);
            await model.updateRoomsForMoveTenant(db, [stay.room_id]);
            const next = (
                await model.insertTenanciesForMoveTenant(db, [
                    stay.tenant_id,
                    room.room_id,
                    stay.car_count,
                    stay.motorcycle_count,
                ])
            ).rows[0];
            await model.updateRoomsForMoveTenant2(db, [room.room_id]);
            await audit(db, context, 'tenancy.move', 'tenancies', stay.tenancy_id, {
                new_tenancy_id: next.tenancy_id,
                room_id: room.room_id,
            });
        });
        return reply(
            {
                message: 'ย้ายห้องแล้ว เก็บประวัติห้องเดิมไว้',
            },
            200,
        );
    }

    async function updateTenant(context) {
        const b = context.input;
        if (!b.full_name?.trim() || !b.phone?.trim()) throw fail('กรอกชื่อและเบอร์โทร');
        const result = await model.updateTenantsForUpdateTenant(pool, [
            b.full_name.trim(),
            b.phone.trim(),
            b.address || null,
            context.params.tenantId,
            context.dormId,
        ]);
        if (!result.rowCount) throw fail('ไม่พบผู้เช่า', 404);
        return reply(
            {
                message: 'แก้ไขข้อมูลผู้เช่าแล้ว',
            },
            200,
        );
    }

    async function listTenants(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let tenantList = [];
            {
                const result = await model.findTenantsForListTenants(pool, [dormId]);
                tenantList = result.rows;
            }
            return reply(
                {
                    tenants: tenantList,
                },
                200,
            );
        } catch (err) {
            console.error('List tenants error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลผู้เช่า',
                },
                500,
            );
        }
    }

    async function listRegistrations(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let list = [];
            {
                const result = await model.findTenantRegistrationsForListRegistrations(pool, [dormId]);
                list = result.rows;
            }
            return reply(
                {
                    registrations: list,
                },
                200,
            );
        } catch (err) {
            console.error('List registrations error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงรายการคำขอลงทะเบียน',
                },
                500,
            );
        }
    }

    async function approveRegistration(context) {
        try {
            let approvalJob;
            const regId = parseInt(context.params.id);
            const admin_id = context.actor.admin_id;
            const now = new Date();
            const effectiveMonthStr = require('../utils/date').month(now) + '-01';
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForApproveRegistration(client, []);
                    const regRes = await model.findTenantRegistrationsForApproveRegistration(client, [regId]);
                    if (regRes.rows.length === 0) throw new Error('ไม่พบคำขอลงทะเบียน');
                    const reg = regRes.rows[0];
                    if (reg.status !== 'pending') throw new Error('คำขอนี้ได้รับการพิจารณาไปแล้ว');
                    const roomRes = await model.findRoomsForApproveRegistration(client, [
                        reg.requested_room_id,
                    ]);
                    if (roomRes.rows.length === 0) throw new Error('ไม่พบห้องพักที่ขอ');
                    const room = roomRes.rows[0];
                    const missing = await model.findDormDocumentRequirementsForApproveRegistration(client, [
                        reg.dorm_id,
                        regId,
                    ]);
                    if (missing.rowCount) throw new Error('กรุณารอผู้เช่าส่งเอกสารที่ต้องแก้ไขให้ครบ');
                    if (room.status !== 'vacant') {
                        throw new Error(`ห้อง ${room.room_number} ไม่ว่าง`);
                    }
                    let tenantId = null;
                    const tenCheck = await model.findTenantsForApproveRegistration(client, [
                        reg.dorm_id,
                        reg.liff_user_id,
                    ]);
                    if (tenCheck.rows.length > 0) {
                        tenantId = tenCheck.rows[0].tenant_id;
                        await model.updateTenantsForApproveRegistration(client, [
                            reg.full_name,
                            reg.phone,
                            tenantId,
                        ]);
                    } else {
                        const tenIns = await model.insertTenantsForApproveRegistration(client, [
                            reg.dorm_id,
                            reg.liff_user_id,
                            reg.full_name,
                            reg.phone,
                        ]);
                        tenantId = tenIns.rows[0].tenant_id;
                    }
                    const stayIns = await model.insertTenanciesForApproveRegistration(client, [
                        tenantId,
                        room.room_id,
                        reg.car_count || 0,
                        reg.motorcycle_count || 0,
                    ]);
                    const tenancyId = stayIns.rows[0].tenancy_id;
                    const priceRes = await model.findRoomTypePricesForApproveRegistration(client, [
                        room.room_type_id,
                    ]);
                    if (!priceRes.rowCount) throw new Error('ยังไม่มีราคาประเภทห้องที่มีผลในวันเข้าพัก');
                    await model.updateRoomsForApproveRegistration(client, [room.room_id]);
                    await model.updateTenantRegistrationsForApproveRegistration(client, [
                        admin_id,
                        tenancyId,
                        regId,
                    ]);
                    await model.updateTenantRegistrationDocumentsForApproveRegistration(client, [
                        admin_id,
                        regId,
                    ]);
                    approvalJob = await ctx.registrationNotifications.enqueue(
                        client,
                        context,
                        reg,
                        'approved',
                    );
                    await model.commitTransactionForApproveRegistration(client, []);
                } catch (err) {
                    await model.rollbackTransactionForApproveRegistration(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            const notification = approvalJob
                ? await ctx.registrationNotifications.deliverSafely(approvalJob)
                : null;
            return reply(
                {
                    message: notification?.sent
                        ? 'อนุมัติการลงทะเบียนและส่งแจ้งเตือนทาง LINE แล้ว'
                        : 'อนุมัติการลงทะเบียนแล้ว ระบบจะลองส่งแจ้งเตือนทาง LINE อีกครั้ง',
                    notification,
                },
                200,
            );
        } catch (err) {
            console.error('Approve registration error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการอนุมัติ: ' + err.message,
                },
                500,
            );
        }
    }

    async function checkoutTenant(context) {
        try {
            const tenancyId = parseInt(context.params.id);
            const now = new Date().toISOString().substring(0, 10);
            {
                const stayRes = await model.findTenanciesForCheckoutTenant(pool, [tenancyId]);
                if (stayRes.rows.length === 0)
                    return reply(
                        {
                            error: 'ไม่พบข้อมูลการเช่า',
                        },
                        404,
                    );
                const roomId = stayRes.rows[0].room_id;
                await model.updateTenanciesForCheckoutTenant(pool, [tenancyId]);
                await model.updateRoomsForCheckoutTenant(pool, [roomId]);
            }
            return reply(
                {
                    message: 'บันทึกการย้ายออกและปรับสถานะห้องเป็นห้องว่างเรียบร้อยแล้ว',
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
    return {
        returnRegistrationDocuments,
        moveTenant,
        updateTenant,
        listTenants,
        listRegistrations,
        approveRegistration,
        checkoutTenant,
    };
};
