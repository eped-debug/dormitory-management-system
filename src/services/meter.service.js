'use strict';
module.exports = function createMeterService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/meter.model');
    const { reply } = require('../utils/response');
    const { saveBase64File } = require('../utils/uploads');
    async function setMeterPermissions(context) {
        const b = context.input;
        if (typeof b.water !== 'boolean' || typeof b.electric !== 'boolean')
            throw fail('สิทธิ์ต้องเป็นเปิดหรือปิด');
        await tx(pool, async (db) => {
            for (const type of ['water', 'electric'])
                await model.insertDormMeterPermissionsForSetMeterPermissions(db, [
                    context.dormId,
                    type,
                    b[type],
                ]);
        });
        return reply(
            {
                message: 'บันทึกสิทธิ์ผู้เช่าจดมิเตอร์แล้ว',
            },
            200,
        );
    }

    async function listMeters(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const { billing_month, utility_type = 'electric', floor } = context.query;
            const bMonth = billing_month || require('../utils/date').month() + '-01';
            const uType = utility_type === 'water' ? 'water' : 'electric';
            const numFloor = floor && floor !== 'all' ? parseInt(floor) : null;
            const dObj = new Date(bMonth);
            dObj.setUTCMonth(dObj.getUTCMonth() - 1);
            const prevMonthStr = dObj.toISOString().substring(0, 7) + '-01';
            let list = [];
            {
                let filterSql = 'r.dorm_id = $1';
                let params = [dormId, bMonth, uType, prevMonthStr];
                if (numFloor !== null) {
                    filterSql += ` AND r.floor = $5`;
                    params.push(numFloor);
                }
                const result = await model.findRoomsForListMeters(pool, params, [filterSql]);
                list = result.rows;
            }
            return reply(
                {
                    meters: list,
                    permissions: (await model.getPermissions(pool, [dormId])).rows,
                },
                200,
            );
        } catch (err) {
            console.error('Get meters error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลมิเตอร์',
                },
                500,
            );
        }
    }

    async function saveMeterPhoto(context) {
        const b = context.input;
        if (
            typeof b.billing_month !== 'string' ||
            !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(b.billing_month) ||
            !['water', 'electric'].includes(b.utility_type)
        )
            throw fail('เลือกรอบเดือนและประเภทมิเตอร์ให้ถูกต้อง');
        if (b.floor === null || b.floor === undefined || b.floor === '' || !Number.isInteger(Number(b.floor)))
            throw fail('เลือกชั้นที่ถ่ายรูป');
        const roomId = b.room_id == null ? null : Number(b.room_id);
        if (roomId !== null && (!Number.isInteger(roomId) || roomId < 1)) throw fail('เลือกห้องให้ถูกต้อง');
        let batch;
        await tx(pool, async (db) => {
            const rooms = (await model.lockPhotoRooms(db, [context.dormId, Number(b.floor), roomId])).rows;
            if (!rooms.length) throw fail('ห้องหรือชั้นไม่อยู่ในหอพักนี้', 403);
            for (const room of rooms)
                if (
                    (
                        await model.findBillItemsForSaveMeterBatch(db, [
                            room.room_id,
                            b.utility_type,
                            b.billing_month,
                        ])
                    ).rowCount
                )
                    throw fail('มิเตอร์ถูกใช้ในใบแจ้งหนี้แล้ว ไม่สามารถเปลี่ยนภาพได้', 409);
            if (typeof b.photo_base64 !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(b.photo_base64))
                throw fail('แนบภาพ JPG หรือ PNG');
            const url = saveBase64File(b.photo_base64, 'meters', 'meter_photo_' + b.utility_type);
            if (!url) throw fail('บันทึกรูปไม่สำเร็จ ใช้ JPG/PNG ขนาดไม่เกิน 8 MB');
            batch = (
                await model.insertMeterPhotoBatchesForSaveMeterBatch(db, [
                    context.dormId,
                    roomId === null ? Number(b.floor) : null,
                    b.utility_type,
                    b.billing_month,
                    url,
                    context.actor.admin_id,
                    roomId,
                ])
            ).rows[0];
        });
        return reply(
            { message: 'บันทึกรูปแล้ว เปิดบนคอมพิวเตอร์เพื่อกรอกเลขต่อได้', batch_id: batch.batch_id },
            200,
        );
    }

    async function saveMeterBatch(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const admin_id = context.actor.admin_id;
            const { billing_month, utility_type, floor, photo_base64, readings } = context.input;
            if (!billing_month)
                return reply(
                    {
                        error: 'กรุณาเลือกรอบเดือนมิเตอร์',
                    },
                    400,
                );
            if (!['water', 'electric'].includes(utility_type))
                return reply(
                    {
                        error: 'กรุณาเลือกประเภทมิเตอร์น้ำหรือไฟฟ้า',
                    },
                    400,
                );
            if (!Array.isArray(readings) || !readings.length)
                return reply(
                    {
                        error: 'กรุณากรอกเลขมิเตอร์อย่างน้อย 1 ห้อง',
                    },
                    400,
                );
            if (
                readings.some(
                    (r) =>
                        !Number.isInteger(Number(r.room_id)) ||
                        Number(r.room_id) < 1 ||
                        r.current_value === null ||
                        r.current_value === undefined ||
                        String(r.current_value).trim() === '' ||
                        !Number.isFinite(Number(r.current_value)),
                )
            )
                throw fail('กรอกเลขมิเตอร์ให้ถูกต้อง หรือใช้ปุ่มบันทึกรูปไว้ก่อนหากยังไม่กรอกเลข');
            if (
                !photo_base64 &&
                readings.some(
                    (r) => !Number.isInteger(Number(r.photo_batch_id)) || Number(r.photo_batch_id) < 1,
                )
            )
                return reply(
                    {
                        error: 'กรุณาแนบรูปมิเตอร์สำหรับการบันทึกโดยเจ้าหน้าที่ หากเป็นรายการผู้เช่าส่งให้ยืนยันรายการพร้อมรูปเดิม',
                    },
                    400,
                );
            if (
                floor === null ||
                floor === undefined ||
                floor === '' ||
                floor === 'all' ||
                !Number.isInteger(Number(floor))
            )
                return reply(
                    {
                        error: 'กรุณาเลือกชั้นให้ตรงกับรูปมิเตอร์ก่อนบันทึก',
                    },
                    400,
                );
            if (
                context.input.room_id &&
                (readings.length !== 1 || Number(readings[0].room_id) !== Number(context.input.room_id))
            )
                throw fail('ภาพรายห้องต้องบันทึกเฉพาะห้องที่เลือก');
            const bMonth = billing_month;
            const uType = utility_type === 'water' ? 'water' : 'electric';
            const numFloor = floor ? parseInt(floor) : null;
            let photoUrl = null;
            if (photo_base64) {
                photoUrl = saveBase64File(photo_base64, 'meters', `meter_${uType}_floor${numFloor || 'all'}`);
            }
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForSaveMeterBatch(client, []);
                    if (photo_base64 && !photoUrl) throw new Error('บันทึกภาพมิเตอร์ไม่สำเร็จ');
                    let batchId = null;
                    if (photo_base64) {
                        const batchIns = await model.insertMeterPhotoBatchesForSaveMeterBatch(client, [
                            dormId,
                            context.input.room_id ? null : numFloor,
                            uType,
                            bMonth,
                            photoUrl || '/uploads/meters/default.jpg',
                            admin_id,
                            context.input.room_id ? Number(context.input.room_id) : null,
                        ]);
                        batchId = batchIns.rows[0].batch_id;
                    }
                    const periodStart = new Date(bMonth);
                    const periodEnd = new Date(bMonth);
                    periodEnd.setMonth(periodEnd.getMonth() + 1);
                    for (const r of readings) {
                        const roomId = parseInt(r.room_id);
                        const roomCheck = await model.findRoomsForSaveMeterBatch(client, [
                            roomId,
                            dormId,
                            numFloor,
                        ]);
                        if (!roomCheck.rowCount) throw new Error('ห้องไม่ตรงกับหอพักหรือชั้นที่เลือก');
                        const locked = await model.findBillItemsForSaveMeterBatch(client, [
                            roomId,
                            uType,
                            bMonth,
                        ]);
                        if (locked.rowCount) throw new Error('มิเตอร์ถูกใช้ในใบแจ้งหนี้แล้ว');
                        let readingBatchId = batchId;
                        if (!photo_base64) {
                            const saved = await model.findSavedPhoto(client, [
                                Number(r.photo_batch_id),
                                dormId,
                                uType,
                                bMonth,
                                roomId,
                                numFloor,
                            ]);
                            if (!saved.rowCount)
                                throw fail('รูปที่บันทึกไว้ไม่ตรงหอ ห้อง ประเภท หรือรอบเดือน', 403);
                            readingBatchId = saved.rows[0].batch_id;
                        }
                        const prevVal = parseFloat(r.previous_value || 0);
                        const currVal = parseFloat(r.current_value);
                        if (!isNaN(currVal)) {
                            if (currVal < prevVal) {
                                throw new Error(
                                    `ห้องพักเลขที่ ${r.room_number || roomId}: ตัวเลขปัจจุบัน (${currVal}) ต้องไม่น้อยกว่าตัวเลขก่อนหน้า (${prevVal})`,
                                );
                            }
                            await model.insertMeterReadingsForSaveMeterBatch(client, [
                                roomId,
                                uType,
                                bMonth,
                                periodStart,
                                periodEnd,
                                prevVal,
                                currVal,
                                readingBatchId,
                                admin_id,
                            ]);
                        }
                    }
                    await model.commitTransactionForSaveMeterBatch(client, []);
                } catch (err) {
                    await model.rollbackTransactionForSaveMeterBatch(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'บันทึกมิเตอร์สำเร็จเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            console.error('Save meters error:', err);
            return reply(
                {
                    error: err.message,
                },
                err.status || 500,
            );
        }
    }

    async function reviewMeter(context) {
        try {
            const readingId = parseInt(context.params.readingId);
            const admin_id = context.actor.admin_id;
            const { current_value, status = 'confirmed', review_note } = context.input;
            if (!['confirmed', 'needs_correction'].includes(status))
                return reply(
                    {
                        error: 'กรุณาเลือกยืนยันมิเตอร์หรือขอแก้ไข',
                    },
                    400,
                );
            if (status === 'needs_correction' && !review_note?.trim())
                return reply(
                    {
                        error: 'กรุณาระบุเหตุผลที่ต้องแก้ไขมิเตอร์',
                    },
                    400,
                );
            if (
                current_value !== undefined &&
                (current_value === '' || current_value === null || !Number.isFinite(Number(current_value)))
            )
                return reply(
                    {
                        error: 'เลขมิเตอร์ต้องเป็นตัวเลข',
                    },
                    400,
                );
            const response = await require('../models/transaction')(pool, async (db) => {
                const existing = (await model.findMeterReadingsForReviewMeter(db, [readingId])).rows[0];
                if (!existing)
                    return reply(
                        {
                            error: 'ไม่พบรายการมิเตอร์',
                        },
                        404,
                    );
                if (current_value !== undefined && Number(current_value) < Number(existing.previous_value))
                    return reply(
                        {
                            error: 'เลขมิเตอร์ต้องไม่น้อยกว่าครั้งก่อน',
                        },
                        400,
                    );
                if (
                    existing.status === 'confirmed' &&
                    status === 'confirmed' &&
                    (current_value === undefined || Number(current_value) === Number(existing.current_value))
                )
                    return reply(
                        {
                            message: 'รายการมิเตอร์นี้ยืนยันแล้ว',
                        },
                        200,
                    );
                if ((await model.findBillItemsForReviewMeter(db, [readingId])).rowCount)
                    return reply(
                        {
                            error: 'มิเตอร์นี้ใช้ในใบแจ้งหนี้แล้ว ไม่สามารถแก้ไขได้',
                        },
                        409,
                    );
                await model.updateMeterReadingsForReviewMeter(db, [
                    current_value !== undefined ? parseFloat(current_value) : null,
                    status,
                    admin_id,
                    review_note || null,
                    readingId,
                ]);
            });
            if (response) return response;
            return reply(
                {
                    message: 'ตรวจสอบและยืนยันมิเตอร์สำเร็จ',
                },
                200,
            );
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                err.status || 500,
            );
        }
    }
    return { setMeterPermissions, listMeters, saveMeterBatch, saveMeterPhoto, reviewMeter };
};
