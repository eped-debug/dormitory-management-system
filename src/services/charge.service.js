'use strict';
module.exports = function createChargeService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/charge.model');
    const { audit } = require('./audit.service');
    const { reply } = require('../utils/response');
    async function createChargeType(context) {
        const b = context.input;
        if (
            !b.charge_name?.trim() ||
            !/^[a-z_][a-z_0-9]{0,49}$/.test(b.charge_code || '') ||
            !Number.isFinite(Number(b.amount)) ||
            Number(b.amount) < 0
        )
            throw fail('ข้อมูลค่าใช้จ่ายไม่ถูกต้อง');
        if (['electric', 'water_metered', 'water_flat', 'late_fee', 'common_fee'].includes(b.charge_code))
            throw fail('รหัสค่าใช้จ่ายนี้มีใช้งานแล้ว');
        if (!require('../utils/calendar-date').calendarDate(b.effective_from || b.effective_month || ''))
            throw fail('กำหนดวันที่เริ่มมีผลเป็นวัน/เดือน/ปีที่ถูกต้อง');
        await tx(pool, async (db) => {
            const row = (
                await model.insertDormChargeTypesForCreateChargeType(db, [
                    context.dormId,
                    b.charge_name.trim(),
                    b.charge_code,
                ])
            ).rows[0];
            await model.insertDormChargePricesForCreateChargeType(db, [
                row.charge_type_id,
                b.amount,
                b.effective_from || b.effective_month,
                context.actor.admin_id,
            ]);
            await audit(db, context, 'charge.create', 'dorm_charge_types', row.charge_type_id, b);
        });
        return reply(
            {
                message: 'เพิ่มค่าใช้จ่ายรายเดือนแล้ว',
            },
            200,
        );
    }

    async function updateCommonRates(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const admin_id = context.actor.admin_id;
            const { electric_rate, water_rate, common_fee, effective_month } = context.input;
            const effMonth =
                context.input.effective_from || effective_month || require('../utils/date').date();
            if (!require('../utils/calendar-date').calendarDate(effMonth)) throw fail('วันที่มีผลไม่ถูกต้อง');
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForUpdateCommonRates(client, []);
                    if (electric_rate !== undefined) {
                        const ct = await model.findDormChargeTypesForUpdateCommonRates(client, [dormId]);
                        if (ct.rows.length > 0) {
                            await model.insertDormChargePricesForUpdateCommonRates(client, [
                                ct.rows[0].charge_type_id,
                                parseFloat(electric_rate),
                                effMonth,
                                admin_id,
                            ]);
                        }
                    }
                    if (water_rate !== undefined) {
                        const ct = await model.findDormChargeTypesForUpdateCommonRates2(client, [dormId]);
                        if (ct.rows.length > 0) {
                            await model.insertDormChargePricesForUpdateCommonRates2(client, [
                                ct.rows[0].charge_type_id,
                                parseFloat(water_rate),
                                effMonth,
                                admin_id,
                            ]);
                        }
                    }
                    if (common_fee !== undefined) {
                        const ct = await model.findDormChargeTypesForUpdateCommonRates3(client, [dormId]);
                        if (ct.rows.length > 0) {
                            await model.insertDormChargePricesForUpdateCommonRates3(client, [
                                ct.rows[0].charge_type_id,
                                parseFloat(common_fee),
                                effMonth,
                                admin_id,
                            ]);
                        }
                    }
                    await model.commitTransactionForUpdateCommonRates(client, []);
                } catch (err) {
                    await model.rollbackTransactionForUpdateCommonRates(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'บันทึกอัตราค่าบริการส่วนกลางและเก็บประวัติราคาเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Update common rates error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการบันทึกค่าบริการ: ' + err.message,
                },
                500,
            );
        }
    }
    return { createChargeType, updateCommonRates };
};
