'use strict';
module.exports = function createRoomService(ctx) {
    const model = require('../models/room.model');
    const { pool } = ctx;
    const { reply } = require('../utils/response');
    async function listRooms(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            let roomList = [];
            {
                const result = await model.findRoomsForListRooms(pool, [dormId]);
                roomList = result.rows;
            }
            return reply(
                {
                    rooms: roomList,
                    equipment_options: (await require('../models/room-equipment').listOptions(pool, dormId))
                        .rows,
                },
                200,
            );
        } catch (err) {
            console.error('List rooms error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลห้องพัก',
                },
                500,
            );
        }
    }

    async function createRoom(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const {
                room_number,
                floor,
                room_type_id,
                initial_water_meter = 0,
                initial_electric_meter = 0,
                equipment = [],
            } = context.input;
            if (!room_number || floor === undefined || !room_type_id) {
                return reply(
                    {
                        error: 'กรุณากรอกเลขห้อง ชั้น และประเภทห้องพัก',
                    },
                    400,
                );
            }
            const roomNumStr = String(room_number).trim();
            const numFloor = parseInt(floor);
            {
                const countRes = await model.findRoomsForCreateRoom(pool, [dormId]);
                if (parseInt(countRes.rows[0].count) >= 80) {
                    return reply(
                        {
                            error: 'หอพักนี้มีห้องพักเต็มขีดจำกัดแล้ว (สูงสุด 80 ห้องต่อหอพัก)',
                        },
                        400,
                    );
                }
                const dupRes = await model.findRoomsForCreateRoom2(pool, [dormId, roomNumStr]);
                if (dupRes.rows.length > 0) {
                    return reply(
                        {
                            error: `หมายเลขห้อง ${roomNumStr} มีอยู่ในระบบแล้ว`,
                        },
                        400,
                    );
                }
                const client = await pool.connect();
                try {
                    await model.beginTransactionForCreateRoom(client, []);
                    const now = new Date();
                    const insRes = await model.insertRoomsForCreateRoom(client, [
                        dormId,
                        roomNumStr,
                        numFloor,
                        room_type_id,
                        parseFloat(initial_water_meter || 0),
                        now,
                        parseFloat(initial_electric_meter || 0),
                    ]);
                    const newRoomId = insRes.rows[0].room_id;
                    if (Array.isArray(equipment))
                        await require('../models/room-equipment').save(client, newRoomId, equipment);
                    await model.commitTransactionForCreateRoom(client, []);
                    return reply(
                        {
                            message: `สร้างห้อง ${roomNumStr} สำเร็จเรียบร้อยแล้ว`,
                        },
                        200,
                    );
                } catch (err) {
                    await model.rollbackTransactionForCreateRoom(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
        } catch (err) {
            console.error('Create single room error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการสร้างห้อง: ' + err.message,
                },
                500,
            );
        }
    }

    async function createRoomBatch(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const {
                floor,
                count,
                start_number,
                room_type_id,
                initial_water_meter = 0,
                initial_electric_meter = 0,
                equipment = [],
            } = context.input;
            const numFloor = parseInt(floor);
            const numCount = parseInt(count);
            const numStart =
                start_number !== undefined && start_number !== ''
                    ? parseInt(start_number)
                    : numFloor * 100 + 1;
            if (isNaN(numFloor) || isNaN(numCount) || numCount <= 0 || !room_type_id) {
                return reply(
                    {
                        error: 'กรุณาระบุชั้น จำนวนห้อง และประเภทห้องพักให้ถูกต้อง',
                    },
                    400,
                );
            }
            const now = new Date();
            const createdRoomNumbers = [];
            {
                const countRes = await model.findRoomsForCreateRoomBatch(pool, [dormId]);
                const currentTotal = parseInt(countRes.rows[0].count);
                if (currentTotal + numCount > 80) {
                    return reply(
                        {
                            error: `ไม่สามารถสร้างได้ เนื่องจากจะเกินขีดจำกัด 80 ห้องต่อหอพัก (ปัจจุบันมี ${currentTotal} ห้อง, เพิ่มได้อีก ${80 - currentTotal} ห้อง)`,
                        },
                        400,
                    );
                }
                const client = await pool.connect();
                try {
                    await model.beginTransactionForCreateRoomBatch(client, []);
                    for (let i = 0; i < numCount; i++) {
                        const rNum = String(numStart + i);
                        const check = await model.findRoomsForCreateRoomBatch2(client, [dormId, rNum]);
                        if (check.rows.length === 0) {
                            const rIns = await model.insertRoomsForCreateRoomBatch(client, [
                                dormId,
                                rNum,
                                numFloor,
                                room_type_id,
                                0,
                                now,
                                0,
                            ]);
                            const rId = rIns.rows[0].room_id;
                            createdRoomNumbers.push(rNum);
                            if (Array.isArray(equipment))
                                await require('../models/room-equipment').save(client, rId, equipment);
                        }
                    }
                    await model.commitTransactionForCreateRoomBatch(client, []);
                } catch (err) {
                    await model.rollbackTransactionForCreateRoomBatch(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: `สร้างห้องพักเป็นชุดสำเร็จ ${createdRoomNumbers.length} ห้อง (${createdRoomNumbers.join(', ')})`,
                    rooms: createdRoomNumbers,
                },
                200,
            );
        } catch (err) {
            console.error('Batch create rooms error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการสร้างห้องชุด: ' + err.message,
                },
                500,
            );
        }
    }

    async function updateRoom(context) {
        try {
            const roomId = parseInt(context.params.id);
            const { room_number, floor, room_type_id, status, equipment } = context.input;
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForUpdateRoom(client, []);
                    const originalRoom = (
                        await client.query('SELECT room_type_id FROM rooms WHERE room_id=$1 FOR UPDATE', [
                            roomId,
                        ])
                    ).rows[0];
                    if (
                        room_type_id &&
                        originalRoom &&
                        Number(room_type_id) !== originalRoom.room_type_id &&
                        (await client.query('SELECT 1 FROM tenancies WHERE room_id=$1 LIMIT 1', [roomId]))
                            .rowCount
                    )
                        throw require('../utils/errors').fail(
                            'ห้องมีประวัติการเข้าพักแล้ว ไม่สามารถเปลี่ยนประเภทที่ใช้คำนวณราคาเดิมได้',
                        );
                    if (
                        context.input.initial_water_meter !== undefined ||
                        context.input.initial_electric_meter !== undefined
                    ) {
                        const values = ['initial_water_meter', 'initial_electric_meter'].map((k) =>
                            context.input[k] === undefined ? null : Number(context.input[k]),
                        );
                        if (values.some((v) => v !== null && (!Number.isFinite(v) || v < 0)))
                            throw new Error('เลขมิเตอร์เริ่มต้นต้องเป็นตัวเลขตั้งแต่ศูนย์');
                        await model.updateInitialReadings(client, roomId, ...values);
                    }
                    await model.updateRoomsForUpdateRoom(client, [
                        room_number ? String(room_number).trim() : null,
                        floor !== undefined ? parseInt(floor) : null,
                        room_type_id ? parseInt(room_type_id) : null,
                        status || null,
                        roomId,
                    ]);
                    if (Array.isArray(equipment))
                        await require('../models/room-equipment').save(client, roomId, equipment);
                    await model.commitTransactionForUpdateRoom(client, []);
                } catch (err) {
                    await model.rollbackTransactionForUpdateRoom(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'แก้ไขข้อมูลห้องพักสำเร็จ',
                },
                200,
            );
        } catch (err) {
            console.error('Update room error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการแก้ไขห้อง: ' + err.message,
                },
                err.status || 500,
            );
        }
    }

    async function removeRoom(context) {
        try {
            const roomId = parseInt(context.params.id);
            {
                const check = await model.findRoomsForRemoveRoom(pool, [roomId]);
                if (check.rows.length === 0)
                    return reply(
                        {
                            error: 'ไม่พบห้องพัก',
                        },
                        404,
                    );
                if (check.rows[0].status === 'occupied') {
                    return reply(
                        {
                            error: 'ไม่สามารถลบห้องที่มีผู้เช่าอยู่ได้',
                        },
                        400,
                    );
                }
                await model.deleteRoomEquipmentForRemoveRoom(pool, [roomId]);
                await model.deleteRoomsForRemoveRoom(pool, [roomId]);
            }
            return reply(
                {
                    message: 'ลบห้องพักเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Delete room error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการลบห้อง: ' + err.message,
                },
                500,
            );
        }
    }
    return { listRooms, createRoom, createRoomBatch, updateRoom, removeRoom };
};
