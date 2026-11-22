'use strict';
module.exports = function createDormService(ctx) {
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { pool } = ctx;
    const model = require('../models/dorm.model');
    const { audit } = require('./audit.service');
    const { reply } = require('../utils/response');
    const { encryptSecret } = require('../utils/encryption');
    async function publishPriceAnnouncement(context) {
        const b = context.input;
        if (!b.title?.trim() || !b.message?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(b.effective_from || ''))
            throw fail('กรอกหัวข้อ เนื้อหา และวันมีผล');
        const a = await tx(pool, async (db) => {
            const settings = (await model.findDormSettingsForPublishPriceAnnouncement(db, [context.dormId]))
                .rows[0];
            const row = (
                await model.insertPriceAnnouncementsForPublishPriceAnnouncement(db, [
                    context.dormId,
                    b.title.trim(),
                    b.message.trim(),
                    b.effective_from,
                    context.actor.admin_id,
                    settings.price_notice_days,
                ])
            ).rows[0];
            const text = `${b.title.trim()}\n${b.message.trim()}\nมีผลวันที่ ${b.effective_from}`;
            await model.insertLineNotificationsForPublishPriceAnnouncement(db, [
                row.announcement_id,
                JSON.stringify({
                    messages: [
                        {
                            type: 'text',
                            text,
                        },
                    ],
                }),
                context.dormId,
            ]);
            await audit(db, context, 'announcement.publish', 'price_announcements', row.announcement_id, row);
            return row;
        });
        return reply(
            {
                message: 'เผยแพร่ประกาศและเข้าคิวแจ้ง LINE แล้ว',
                announcement: a,
            },
            200,
        );
    }

    async function listPriceAnnouncements(context) {
        return reply(
            {
                announcements: (
                    await model.findPriceAnnouncementsForListPriceAnnouncements(pool, [context.dormId])
                ).rows,
            },
            200,
        );
    }

    async function updateDorm(context) {
        const b = context.input;
        if (
            !b.name?.trim() ||
            !b.address?.trim() ||
            !b.province?.trim() ||
            !b.district?.trim() ||
            !b.subdistrict?.trim() ||
            !/^\d{5}$/.test(b.postal_code || '')
        )
            throw fail('กรอกข้อมูลหอพักและที่อยู่ให้ครบ');
        await model.updateDormsForUpdateDorm(pool, [
            b.name,
            b.address,
            b.province,
            b.district,
            b.subdistrict,
            b.postal_code,
            b.phone || null,
            b.promptpay_id || null,
            context.dormId,
        ]);
        return reply(
            {
                message: 'แก้ไขข้อมูลหอพักแล้ว',
            },
            200,
        );
    }

    async function archiveDorm(context) {
        await tx(pool, async (db) => {
            await model.findDormsForArchiveDorm(db, [context.dormId]);
            if ((await model.findTenanciesForArchiveDorm(db, [context.dormId])).rowCount)
                throw fail('ต้องสิ้นสุดการเช่าให้ครบก่อนปิดหอพัก');
            await model.updateDormsForArchiveDorm(db, [context.dormId]);
            await audit(db, context, 'dorm.archive', 'dorms', context.dormId, {});
        });
        return reply(
            {
                message: 'ปิดใช้งานหอพักแล้ว เก็บประวัติเดิมไว้',
            },
            200,
        );
    }

    async function listDorms(context) {
        try {
            const admin_id = context.actor.admin_id;
            let dormList = [];
            {
                const result = await model.findDormsForListDorms(pool, [admin_id]);
                dormList = result.rows;
            }
            return reply(
                {
                    dormitories: dormList,
                },
                200,
            );
        } catch (err) {
            console.error('List dorms error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลหอพัก',
                },
                500,
            );
        }
    }

    async function getDorm(context) {
        try {
            const dormId = parseInt(context.params.id);
            let dorm = null;
            let settings = null;
            let lineOA = null;
            let docRequirements = [];
            let chargePrices = [];
            let roomTypes = [];
            {
                const dRes = await model.findDormsForGetDorm(pool, [dormId]);
                if (dRes.rows.length === 0)
                    return reply(
                        {
                            error: 'ไม่พบหอพักนี้',
                        },
                        404,
                    );
                dorm = dRes.rows[0];
                const sRes = await model.findDormSettingsForGetDorm(pool, [dormId]);
                settings = sRes.rows[0] || {};
                settings.invoice_remarks = await require('../models/settings.model').invoiceRemarks(
                    pool,
                    dormId,
                );
                settings.payment_due_days = await require('../models/settings.model').getDuePolicy(
                    pool,
                    dormId,
                );
                const lRes = await model.findLineOaChannelsForGetDorm(pool, [dormId]);
                lineOA = lRes.rows[0] || null;
                const docRes = await model.findDormDocumentRequirementsForGetDorm(pool, [dormId]);
                docRequirements = docRes.rows;
                const cRes = await model.findDormChargeTypesForGetDorm(pool, [dormId]);
                chargePrices = cRes.rows;
                const rtRes = await model.findRoomTypesForGetDorm(pool, [dormId]);
                roomTypes = rtRes.rows;
            }
            return reply(
                {
                    dormitory: {
                        ...dorm,
                        bank_accounts: (
                            await pool.query(
                                'SELECT bank_account_id,bank_name,bank_account_number,bank_account_name FROM dorm_bank_accounts WHERE dorm_id=$1 AND is_active ORDER BY bank_account_id',
                                [dormId],
                            )
                        ).rows,
                        settings,
                        line_oa: lineOA,
                        document_requirements: docRequirements,
                        charge_rates: chargePrices,
                        room_types: roomTypes,
                        meter_permissions: (
                            await require('../models/meter.model').getPermissions(pool, [dormId])
                        ).rows,
                    },
                },
                200,
            );
        } catch (err) {
            console.error('Get dorm details error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการดึงข้อมูลหอพัก',
                },
                500,
            );
        }
    }

    async function createDorm(context) {
        if (
            [
                'line_channel_id',
                'line_channel_secret',
                'line_channel_token',
                'line_liff_id',
                'line_provider_id',
            ].some((key) => context.input[key])
        )
            throw fail('กรุณาใช้ตัวช่วยเชื่อมต่อ LINE OA ในหน้าตั้งค่า', 400);
        try {
            const admin_id = context.actor.admin_id;
            const {
                name,
                address,
                phone,
                promptpay_id,
                electric_rate_per_unit = 8.0,
                water_rate_per_unit = 20.0,
                water_rate_type = 'metered',
                common_fee = 0.0,
                room_types = [
                    {
                        name: 'ห้องมาตรฐาน',
                        room_rate: 3500,
                    },
                ],
                amenities = [
                    'เครื่องปรับอากาศ',
                    'พัดลม',
                    'เครื่องทำน้ำอุ่น',
                    'เตียงและที่นอน',
                    'ตู้เสื้อผ้า',
                    'โต๊ะเครื่องแป้ง',
                    'Wi-Fi ฟรี',
                    'ระเบียงซักล้าง',
                ],
                document_requirements = ['สำเนาบัตรประชาชน'],
                line_channel_id,
                line_channel_secret,
                line_channel_token,
                line_liff_id,
            } = context.input;
            if (
                !context.input.province?.trim() ||
                !context.input.district?.trim() ||
                !context.input.subdistrict?.trim() ||
                !/^\d{5}$/.test(context.input.postal_code || '')
            )
                return reply(
                    {
                        error: 'กรุณากรอกจังหวัด อำเภอ ตำบล และรหัสไปรษณีย์ 5 หลัก',
                    },
                    400,
                );
            if (!name || !address || !phone) {
                return reply(
                    {
                        error: 'กรุณากรอกชื่อหอพัก ที่อยู่ และเบอร์โทรติดต่อ',
                    },
                    400,
                );
            }
            const effectiveMonthStr = require('../utils/date').month() + '-01';
            let newDormId = null;
            {
                const client = await pool.connect();
                try {
                    await model.beginTransactionForCreateDorm(client, []);
                    const dormRes = await model.insertDormsForCreateDorm(client, [
                        admin_id,
                        name.trim(),
                        address.trim(),
                        phone.trim(),
                        promptpay_id ? promptpay_id.trim() : null,
                        context.input.province,
                        context.input.district,
                        context.input.subdistrict,
                        context.input.postal_code,
                    ]);
                    newDormId = dormRes.rows[0].dorm_id;
                    await model.insertDormSettingsForCreateDorm(client, [
                        newDormId,
                        water_rate_type === 'flat' ? 'flat' : 'metered',
                    ]);
                    const elRes = await model.insertDormChargeTypesForCreateDorm(client, [newDormId]);
                    await model.insertDormChargePricesForCreateDorm(client, [
                        elRes.rows[0].charge_type_id,
                        parseFloat(electric_rate_per_unit || 8),
                        effectiveMonthStr,
                        admin_id,
                    ]);
                    const wmRes = await model.insertDormChargeTypesForCreateDorm2(client, [newDormId]);
                    await model.insertDormChargePricesForCreateDorm2(client, [
                        wmRes.rows[0].charge_type_id,
                        parseFloat(water_rate_per_unit || 20),
                        effectiveMonthStr,
                        admin_id,
                    ]);
                    const wfRes = await model.insertDormChargeTypesForCreateDorm3(client, [newDormId]);
                    await model.insertDormChargePricesForCreateDorm3(client, [
                        wfRes.rows[0].charge_type_id,
                        effectiveMonthStr,
                        admin_id,
                    ]);
                    const cfRes = await model.insertDormChargeTypesForCreateDorm4(client, [newDormId]);
                    await model.insertDormChargePricesForCreateDorm4(client, [
                        cfRes.rows[0].charge_type_id,
                        parseFloat(common_fee || 0),
                        effectiveMonthStr,
                        admin_id,
                    ]);
                    if (Array.isArray(room_types) && room_types.length > 0) {
                        for (const rt of room_types) {
                            const tName = (rt.name || 'ห้องมาตรฐาน').trim();
                            const rRate = parseFloat(rt.room_rate || 3500);
                            const rDesc = rt.description || JSON.stringify(amenities);
                            const rtInsert = await model.insertRoomTypesForCreateDorm(client, [
                                newDormId,
                                tName,
                                rDesc,
                            ]);
                            await model.insertRoomTypePricesForCreateDorm(client, [
                                rtInsert.rows[0].room_type_id,
                                rRate,
                                effectiveMonthStr,
                                admin_id,
                            ]);
                        }
                    }
                    if (Array.isArray(document_requirements) && document_requirements.length > 0) {
                        for (const doc of document_requirements) {
                            if (doc && doc.trim()) {
                                await model.insertDormDocumentRequirementsForCreateDorm(client, [
                                    newDormId,
                                    doc.trim(),
                                ]);
                            }
                        }
                    }
                    await model.insertDormMeterPermissionsForCreateDorm(client, [newDormId]);

                    await model.commitTransactionForCreateDorm(client, []);
                } catch (err) {
                    await model.rollbackTransactionForCreateDorm(client, []);
                    throw err;
                } finally {
                    client.release();
                }
            }
            return reply(
                {
                    message: 'สร้างหอพักและตั้งค่าเรียบร้อยแล้ว',
                    dorm_id: newDormId,
                },
                200,
            );
        } catch (err) {
            console.error('Wizard error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการสร้างหอพัก: ' + err.message,
                },
                500,
            );
        }
    }
    return {
        publishPriceAnnouncement,
        listPriceAnnouncements,
        updateDorm,
        archiveDorm,
        listDorms,
        getDorm,
        createDorm,
    };
};
