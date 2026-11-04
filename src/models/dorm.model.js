'use strict';
async function findDormSettingsForPublishPriceAnnouncement(connection, params = []) {
    return connection.query('SELECT price_notice_days FROM dorm_settings WHERE dorm_id=$1', params);
}

async function insertPriceAnnouncementsForPublishPriceAnnouncement(connection, params = []) {
    return connection.query(
        `INSERT INTO price_announcements(dorm_id,title,message,effective_from,status,created_by_admin_id,notice_days_applied,published_at) VALUES($1,$2,$3,$4,'published',$5,$6,now()) RETURNING *`,
        params,
    );
}

async function insertLineNotificationsForPublishPriceAnnouncement(connection, params = []) {
    return connection.query(
        `INSERT INTO line_notifications(tenant_id,notification_type,announcement_id,dedupe_key,message_payload) SELECT DISTINCT t.tenant_id,'price_announcement'::notification_type,$1::int,'announcement:'||$1::text||':'||t.tenant_id,$2::jsonb FROM tenants t JOIN tenancies s USING(tenant_id) WHERE t.dorm_id=$3 AND s.ended_at IS NULL`,
        params,
    );
}

async function findPriceAnnouncementsForListPriceAnnouncements(connection, params = []) {
    return connection.query(
        'SELECT * FROM price_announcements WHERE dorm_id=$1 ORDER BY created_at DESC',
        params,
    );
}

async function updateDormsForUpdateDorm(connection, params = []) {
    return connection.query(
        `UPDATE dorms SET name=$1,address=$2,province=$3,district=$4,subdistrict=$5,postal_code=$6,phone=$7,promptpay_id=$8 WHERE dorm_id=$9`,
        params,
    );
}

async function findDormsForArchiveDorm(connection, params = []) {
    return connection.query('SELECT 1 FROM dorms WHERE dorm_id=$1 FOR UPDATE', params);
}

async function findTenanciesForArchiveDorm(connection, params = []) {
    return connection.query(
        `SELECT 1 FROM tenancies s JOIN rooms r USING(room_id) WHERE r.dorm_id=$1 AND s.ended_at IS NULL`,
        params,
    );
}

async function updateDormsForArchiveDorm(connection, params = []) {
    return connection.query('UPDATE dorms SET is_active=false WHERE dorm_id=$1', params);
}

async function findDormsForListDorms(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    d.dorm_id, d.name, d.address, d.phone, d.promptpay_id, d.is_active, d.created_at,
                    CASE WHEN d.owner_admin_id=$1 THEN 'owner' ELSE 'staff' END AS access_role,
                    (SELECT to_jsonb(m)||COALESCE((SELECT jsonb_object_agg(p.permission_code,true) FROM dorm_membership_permissions mp JOIN permissions p USING(permission_id) WHERE mp.membership_id=m.membership_id AND p.is_active),'{}'::jsonb) FROM dorm_memberships m WHERE m.dorm_id=d.dorm_id AND m.admin_id=$1 AND m.is_active LIMIT 1) AS permissions,
                    COALESCE(r_stat.total_rooms, 0) as total_rooms,
                    COALESCE(r_stat.occupied_rooms, 0) as occupied_rooms,
                    loc.channel_id,
                    ds.invoice_send_day, ds.invoice_send_time
                FROM dorms d
                LEFT JOIN dorm_settings ds ON d.dorm_id = ds.dorm_id
                LEFT JOIN line_oa_channels loc ON d.dorm_id = loc.dorm_id AND loc.is_active = true
                LEFT JOIN (
                    SELECT 
                        dorm_id,
                        COUNT(room_id) as total_rooms,
                        COUNT(CASE WHEN status = 'occupied' THEN 1 END) as occupied_rooms
                    FROM rooms
                    GROUP BY dorm_id
                ) r_stat ON d.dorm_id = r_stat.dorm_id
                WHERE (d.owner_admin_id = $1 OR d.dorm_id IN (
                    SELECT dorm_id FROM dorm_memberships WHERE admin_id = $1 AND is_active = true
                )) AND d.is_active = true
                ORDER BY d.created_at DESC
            `,
        params,
    );
}

async function findDormsForGetDorm(connection, params = []) {
    return connection.query('SELECT * FROM dorms WHERE dorm_id = $1 AND is_active = true', params);
}

async function findDormSettingsForGetDorm(connection, params = []) {
    return connection.query('SELECT * FROM dorm_settings WHERE dorm_id = $1', params);
}

async function findLineOaChannelsForGetDorm(connection, params = []) {
    return connection.query(
        'SELECT line_oa_id, provider_id, channel_id, is_active FROM line_oa_channels WHERE dorm_id = $1 AND is_active = true',
        params,
    );
}

async function findDormDocumentRequirementsForGetDorm(connection, params = []) {
    return connection.query(
        'SELECT q.*,dt.document_name,dt.accepted_file_types FROM dorm_document_requirements q JOIN document_types dt USING(document_type_id) WHERE dorm_id=$1 AND q.is_active ORDER BY requirement_id',
        params,
    );
}

async function findDormChargeTypesForGetDorm(connection, params = []) {
    return connection.query(
        `
                SELECT dct.charge_type_id, dct.charge_name, dct.charge_code, dct.calculation_method, dcp.amount, dcp.effective_from
                FROM dorm_charge_types dct
                LEFT JOIN LATERAL (
                    SELECT amount, effective_from FROM dorm_charge_prices 
                    WHERE charge_type_id = dct.charge_type_id AND effective_from <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date
                    ORDER BY effective_from DESC LIMIT 1
                ) dcp ON true
                WHERE dct.dorm_id = $1 AND dct.is_active = true
            `,
        params,
    );
}

async function findRoomTypesForGetDorm(connection, params = []) {
    return connection.query(
        `
                SELECT rt.room_type_id, rt.type_name, rt.description, rtp.price as room_rate
                FROM room_types rt
                LEFT JOIN LATERAL (
                    SELECT price FROM room_type_prices
                    WHERE room_type_id = rt.room_type_id AND effective_from <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date
                    ORDER BY effective_from DESC LIMIT 1
                ) rtp ON true
                WHERE rt.dorm_id = $1 AND rt.is_active = true
            `,
        params,
    );
}

async function beginTransactionForCreateDorm(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertDormsForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO dorms (owner_admin_id, name, address, phone, promptpay_id, province, district, subdistrict, postal_code, is_active)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true) RETURNING dorm_id`,
        params,
    );
}

async function insertDormSettingsForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_settings (dorm_id, default_water_billing, invoice_auto_send, invoice_send_day, invoice_send_time)
                     VALUES ($1, $2, false, 1, '06:00')`,
        params,
    );
}

async function insertDormChargeTypesForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_types (dorm_id, charge_name, charge_code, calculation_method)
                     VALUES ($1, 'ค่าไฟฟ้า', 'electric', 'per_unit') RETURNING charge_type_id`,
        params,
    );
}

async function insertDormChargePricesForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                     VALUES ($1, $2, $3, $4)`,
        params,
    );
}

async function insertDormChargeTypesForCreateDorm2(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_types (dorm_id, charge_name, charge_code, calculation_method)
                     VALUES ($1, 'ค่าน้ำประปา (ตามหน่วย)', 'water_metered', 'per_unit') RETURNING charge_type_id`,
        params,
    );
}

async function insertDormChargePricesForCreateDorm2(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                     VALUES ($1, $2, $3, $4)`,
        params,
    );
}

async function insertDormChargeTypesForCreateDorm3(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_types (dorm_id, charge_name, charge_code, calculation_method)
                     VALUES ($1, 'ค่าน้ำประปา (เหมาจ่าย)', 'water_flat', 'flat_monthly') RETURNING charge_type_id`,
        params,
    );
}

async function insertDormChargePricesForCreateDorm3(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                     VALUES ($1, 100.00, $2, $3)`,
        params,
    );
}

async function insertDormChargeTypesForCreateDorm4(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_types (dorm_id, charge_name, charge_code, calculation_method)
                     VALUES ($1, 'ค่าส่วนกลาง', 'common_fee', 'flat_monthly') RETURNING charge_type_id`,
        params,
    );
}

async function insertDormChargePricesForCreateDorm4(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                     VALUES ($1, $2, $3, $4)`,
        params,
    );
}

async function insertRoomTypesForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO room_types (dorm_id, type_name, description, is_active)
                             VALUES ($1, $2, $3, true) RETURNING room_type_id`,
        params,
    );
}

async function insertRoomTypePricesForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO room_type_prices (room_type_id, price, effective_from, created_by_admin_id)
                             VALUES ($1, $2, $3, $4)`,
        params,
    );
}

async function insertDormDocumentRequirementsForCreateDorm(connection, params = []) {
    return require('./document.model').insertDormDocumentRequirementsForCreateDocumentRequirement(
        connection,
        [params[0], params[1], params[2] || '', true],
    );
}

async function insertDormMeterPermissionsForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_meter_permissions (dorm_id, utility_type, tenant_can_capture, tenant_can_record)
                     VALUES ($1, 'water', true, true), ($1, 'electric', false, false)`,
        params,
    );
}

async function insertLineOaChannelsForCreateDorm(connection, params = []) {
    return connection.query(
        `INSERT INTO line_oa_channels (dorm_id, provider_id, channel_id, channel_secret_encrypted, access_token_encrypted, is_active)
                         VALUES ($1, $2, $3, $4, $5, true)`,
        params,
    );
}

async function commitTransactionForCreateDorm(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForCreateDorm(connection, params = []) {
    return connection.query('ROLLBACK', params);
}
module.exports = {
    findDormSettingsForPublishPriceAnnouncement,
    insertPriceAnnouncementsForPublishPriceAnnouncement,
    insertLineNotificationsForPublishPriceAnnouncement,
    findPriceAnnouncementsForListPriceAnnouncements,
    updateDormsForUpdateDorm,
    findDormsForArchiveDorm,
    findTenanciesForArchiveDorm,
    updateDormsForArchiveDorm,
    findDormsForListDorms,
    findDormsForGetDorm,
    findDormSettingsForGetDorm,
    findLineOaChannelsForGetDorm,
    findDormDocumentRequirementsForGetDorm,
    findDormChargeTypesForGetDorm,
    findRoomTypesForGetDorm,
    beginTransactionForCreateDorm,
    insertDormsForCreateDorm,
    insertDormSettingsForCreateDorm,
    insertDormChargeTypesForCreateDorm,
    insertDormChargePricesForCreateDorm,
    insertDormChargeTypesForCreateDorm2,
    insertDormChargePricesForCreateDorm2,
    insertDormChargeTypesForCreateDorm3,
    insertDormChargePricesForCreateDorm3,
    insertDormChargeTypesForCreateDorm4,
    insertDormChargePricesForCreateDorm4,
    insertRoomTypesForCreateDorm,
    insertRoomTypePricesForCreateDorm,
    insertDormDocumentRequirementsForCreateDorm,
    insertDormMeterPermissionsForCreateDorm,
    insertLineOaChannelsForCreateDorm,
    commitTransactionForCreateDorm,
    rollbackTransactionForCreateDorm,
};
