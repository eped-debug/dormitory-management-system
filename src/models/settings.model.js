'use strict';
async function updateDormSettingsForUpdatePolicies(connection, params = []) {
    return connection.query(
        'UPDATE dorm_settings SET staff_invitation_valid_days=$1,price_notice_days=$2,invoice_auto_send=COALESCE($4,invoice_auto_send),invoice_send_day=COALESCE($5,invoice_send_day),invoice_send_time=COALESCE($6,invoice_send_time) WHERE dorm_id=$3',
        params.slice(1),
    );
}

async function updateDormsForUpdateSettings(connection, params = []) {
    return connection.query(
        `UPDATE dorms 
                 SET name = COALESCE($1, name), 
                     address = COALESCE($2, address), 
                     phone = COALESCE($3, phone), 
                     promptpay_id = COALESCE($4, promptpay_id),
                     province = COALESCE($6, province), district = COALESCE($7, district), subdistrict = COALESCE($8, subdistrict), postal_code = COALESCE($9, postal_code),
                     updated_at = CURRENT_TIMESTAMP
                 WHERE dorm_id = $5`,
        params,
    );
}

async function insertLineOaChannelsForUpdateSettings(connection, params = []) {
    return connection.query(
        `INSERT INTO line_oa_channels (dorm_id, provider_id, channel_id, channel_secret_encrypted, access_token_encrypted, is_active)
                     VALUES ($1, $2, $3, $4, $5, true)
                     ON CONFLICT (dorm_id) DO UPDATE SET
                        provider_id = EXCLUDED.provider_id,
                        channel_id = EXCLUDED.channel_id,
                        channel_secret_encrypted = EXCLUDED.channel_secret_encrypted,
                        access_token_encrypted = EXCLUDED.access_token_encrypted,
                        is_active = true,
                        updated_at = CURRENT_TIMESTAMP`,
        params,
    );
}

async function insertDormMeterPermissionsForUpdateSettings(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_meter_permissions (dorm_id, utility_type, tenant_can_capture, tenant_can_record)
                     VALUES ($1, 'water', $2, $2)
                     ON CONFLICT (dorm_id, utility_type) DO UPDATE SET
                        tenant_can_capture = EXCLUDED.tenant_can_capture,
                        tenant_can_record = EXCLUDED.tenant_can_record`,
        params,
    );
}
module.exports = {
    updateDormSettingsForUpdatePolicies,
    updateDormsForUpdateSettings,
    insertLineOaChannelsForUpdateSettings,
    insertDormMeterPermissionsForUpdateSettings,
};

module.exports.getDuePolicy = async (db, id) => {
    const r = await db.query(
        "SELECT new_data FROM audit_logs WHERE dorm_id=$1 AND action='billing.due_policy' ORDER BY audit_log_id DESC LIMIT 1",
        [id],
    );
    return r.rows[0]?.new_data?.invoice_due_day || 10;
};

module.exports.invoiceRemarks = async (db, id) =>
    (
        await db.query(
            "SELECT new_data->>'remarks' AS remarks FROM audit_logs WHERE dorm_id=$1 AND action='billing.remarks_policy' ORDER BY audit_log_id DESC LIMIT 1",
            [id],
        )
    ).rows[0]?.remarks || '';
module.exports.openBills = async (db, id) =>
    (
        await db.query(
            "SELECT b.bill_id FROM bills b JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) WHERE r.dorm_id=$1 AND b.document_status='issued' AND b.payment_status<>'paid'",
            [id],
        )
    ).rows;
