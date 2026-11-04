'use strict';
module.exports = function createRoomTypeService(ctx) {
    const { fail } = require('../utils/errors');
    const model = require('../models/room-type.model');
    const { pool } = ctx;
    const { reply } = require('../utils/response');
    async function updateRoomType(context) {
        if (!context.input.type_name?.trim()) throw fail('กรุณากรอกชื่อประเภทห้อง');
        await model.updateRoomTypesForUpdateRoomType(pool, [
            context.input.type_name.trim(),
            context.input.description || null,
            context.params.id,
        ]);
        return reply(
            {
                message: 'แก้ไขประเภทห้องแล้ว',
            },
            200,
        );
    }

    async function listRoomTypes(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let roomTypes = [];
            {
                const result = await model.findRoomTypesForListRoomTypes(pool, [dormId]);
                roomTypes = result.rows;
            }
            return reply(
                {
                    room_types: roomTypes,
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

    async function createRoomType(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const admin_id = context.actor.admin_id;
            const { type_name, room_rate, description } = context.input;
            if (!type_name) {
                return reply(
                    {
                        error: 'กรุณากรอกชื่อประเภทห้อง',
                    },
                    400,
                );
            }
            const effectiveMonthStr = require('../utils/date').month() + '-01';
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForCreateRoomType(client, []);
                    const rtRes = await model.insertRoomTypesForCreateRoomType(client, [
                        dormId,
                        type_name.trim(),
                        description || '',
                    ]);
                    const rtId = rtRes.rows[0].room_type_id;
                    await model.insertRoomTypePricesForCreateRoomType(client, [
                        rtId,
                        parseFloat(room_rate || 0),
                        effectiveMonthStr,
                        admin_id,
                    ]);
                    await model.commitTransactionForCreateRoomType(client, []);
                    return reply(
                        {
                            message: 'เพิ่มประเภทห้องพักสำเร็จ',
                            room_type_id: rtId,
                        },
                        200,
                    );
                } catch (err) {
                    await model.rollbackTransactionForCreateRoomType(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
        } catch (err) {
            console.error('Create room type error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการเพิ่มประเภทห้อง: ' + err.message,
                },
                500,
            );
        }
    }

    async function changeRoomTypePrice(context) {
        try {
            const roomTypeId = parseInt(context.params.id);
            const admin_id = context.actor.admin_id;
            const { price } = context.input;
            if (price === undefined || !Number.isFinite(Number(price)) || Number(price) < 0) {
                return reply(
                    {
                        error: 'กรุณาระบุราคาที่ถูกต้อง',
                    },
                    400,
                );
            }
            const effMonth =
                context.input.effective_from ||
                context.input.effective_month ||
                require('../utils/date').date();
            if (!require('../utils/calendar-date').calendarDate(effMonth)) throw fail('วันที่มีผลไม่ถูกต้อง');
            if (context.input.apply_to_existing_tenants)
                throw fail('ราคาใหม่ใช้ตามวันเริ่มเข้าพัก ผู้เช่าเดิมคงราคาเดิม');
            if (
                (
                    await pool.query(
                        'SELECT 1 FROM tenancies s JOIN rooms r USING(room_id) WHERE r.room_type_id=$1 AND s.started_at >= $2::date LIMIT 1',
                        [roomTypeId, effMonth],
                    )
                ).rowCount
            )
                throw fail(
                    'วันที่นี้กระทบอัตราผู้เช่าที่เข้าพักแล้ว กรุณากำหนดวันที่หลังวันเริ่มเข้าพักของผู้เช่าที่มีอยู่',
                );
            const numPrice = parseFloat(price);
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForChangeRoomTypePrice(client, []);
                    await client.query(
                        'SELECT room_type_id FROM room_types WHERE room_type_id=$1 FOR UPDATE',
                        [roomTypeId],
                    );
                    if (
                        (
                            await client.query(
                                'SELECT 1 FROM tenancies s JOIN rooms r USING(room_id) WHERE r.room_type_id=$1 AND s.started_at >= $2::date LIMIT 1',
                                [roomTypeId, effMonth],
                            )
                        ).rowCount
                    )
                        throw fail('วันที่มีผลกระทบผู้เช่าที่เข้าพักแล้ว');
                    await model.insertRoomTypePricesForChangeRoomTypePrice(client, [
                        roomTypeId,
                        numPrice,
                        effMonth,
                        admin_id,
                    ]);
                    await model.commitTransactionForChangeRoomTypePrice(client, []);
                } catch (err) {
                    await model.rollbackTransactionForChangeRoomTypePrice(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'บันทึกประวัติราคาใหม่สำเร็จเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Update price history error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการบันทึกประวัติราคา: ' + err.message,
                },
                err.status || (err.code === '23505' ? 409 : 400),
            );
        }
    }

    async function getRoomTypePriceHistory(context) {
        try {
            const roomTypeId = parseInt(context.params.id);
            let history = [];
            {
                const result = await model.findRoomTypePricesForGetRoomTypePriceHistory(pool, [roomTypeId]);
                history = result.rows;
            }
            return reply(
                {
                    history,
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

    async function disableRoomType(context) {
        try {
            const id = parseInt(context.params.id);
            {
                await model.updateRoomTypesForDisableRoomType(pool, [id]);
            }
            return reply(
                {
                    message: 'ลบประเภทห้องพักสำเร็จ',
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
        updateRoomType,
        listRoomTypes,
        createRoomType,
        changeRoomTypePrice,
        getRoomTypePriceHistory,
        disableRoomType,
    };
};
