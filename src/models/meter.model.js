'use strict';
async function insertDormMeterPermissionsForSetMeterPermissions(connection, params = []) {
    return connection.query(
        'INSERT INTO dorm_meter_permissions(dorm_id,utility_type,tenant_can_capture,tenant_can_record) VALUES($1,$2,$3,$3) ON CONFLICT(dorm_id,utility_type) DO UPDATE SET tenant_can_capture=EXCLUDED.tenant_can_capture,tenant_can_record=EXCLUDED.tenant_can_record',
        params,
    );
}

async function findRoomsForListMeters(connection, params = [], fragments = []) {
    return connection.query(
        `
                SELECT 
                    r.room_id, r.room_number, r.floor, r.status,
                    mr.reading_id,
                    mr.current_value,
                    COALESCE(mr.previous_value, prev_mr.current_value, CASE WHEN $3 = 'electric' THEN r.initial_electric_value ELSE r.initial_water_value END, 0) as previous_value,
                    mr.consumption_units,
                    mr.status as reading_status,
                    mr.review_note,
                    mr.submitted_by_tenant_id,
                    CASE WHEN mr.submitted_by_tenant_id IS NOT NULL THEN mpb.photo_url ELSE COALESCE(draft.photo_url,mpb.photo_url) END AS photo_url,
                    CASE WHEN mr.submitted_by_tenant_id IS NOT NULL THEN mr.batch_id ELSE COALESCE(draft.batch_id,mr.batch_id) END AS photo_batch_id,
                    t.full_name as tenant_name
                FROM rooms r
                LEFT JOIN tenancies sty ON r.room_id = sty.room_id AND sty.ended_at IS NULL
                LEFT JOIN tenants t ON sty.tenant_id = t.tenant_id
                LEFT JOIN meter_readings mr ON r.room_id = mr.room_id AND mr.utility_type = $3 AND mr.billing_month = $2
                LEFT JOIN meter_readings prev_mr ON r.room_id = prev_mr.room_id AND prev_mr.utility_type = $3 AND prev_mr.billing_month = $4
                LEFT JOIN meter_photo_batches mpb ON mr.batch_id = mpb.batch_id
                LEFT JOIN LATERAL (
                    SELECT b.batch_id,b.photo_url FROM meter_photo_batches b
                    WHERE b.dorm_id=r.dorm_id AND b.utility_type=$3 AND b.billing_month=$2 AND b.taken_by_admin_id IS NOT NULL
                    AND (b.room_id=r.room_id OR (b.room_id IS NULL AND b.floor=r.floor))
                    AND NOT EXISTS (SELECT 1 FROM bill_items bi JOIN bills invoice USING(bill_id) WHERE bi.reading_id=mr.reading_id AND invoice.document_status<>'cancelled')
                    ORDER BY b.batch_id DESC LIMIT 1
                ) draft ON true
                WHERE ${fragments[0]}
                ORDER BY r.floor ASC, r.room_number ASC
            `,
        params,
    );
}

async function beginTransactionForSaveMeterBatch(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertMeterPhotoBatchesForSaveMeterBatch(connection, params = []) {
    return connection.query(
        `INSERT INTO meter_photo_batches (dorm_id, floor, utility_type, billing_month, photo_url, taken_by_admin_id,room_id)
                     VALUES ($1, $2, $3, $4, $5, $6,$7) RETURNING batch_id`,
        params,
    );
}

async function findRoomsForSaveMeterBatch(connection, params = []) {
    return connection.query(
        'SELECT 1 FROM rooms WHERE room_id=$1 AND dorm_id=$2 AND floor=$3 FOR UPDATE',
        params,
    );
}

async function findBillItemsForSaveMeterBatch(connection, params = []) {
    return connection.query(
        "SELECT 1 FROM bill_items i JOIN bills b USING(bill_id) JOIN meter_readings m USING(reading_id) WHERE m.room_id=$1 AND m.utility_type=$2 AND m.billing_month=$3 AND b.document_status<>'cancelled'",
        params,
    );
}

async function insertMeterReadingsForSaveMeterBatch(connection, params = []) {
    return connection.query(
        `INSERT INTO meter_readings 
                                (room_id, utility_type, billing_month, period_start, period_end, previous_value, current_value, batch_id, submitted_by_admin_id, status, reviewed_by_admin_id, reviewed_at)
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'confirmed', $9, CURRENT_TIMESTAMP)
                             ON CONFLICT (room_id, utility_type, billing_month) DO UPDATE SET
                                previous_value = EXCLUDED.previous_value,
                                current_value = EXCLUDED.current_value,
                                batch_id = EXCLUDED.batch_id,
                                status = 'confirmed',
                                reviewed_by_admin_id = EXCLUDED.reviewed_by_admin_id,
                                reviewed_at = CURRENT_TIMESTAMP,
                                updated_at = CURRENT_TIMESTAMP`,
        params,
    );
}

async function commitTransactionForSaveMeterBatch(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForSaveMeterBatch(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findMeterReadingsForReviewMeter(connection, params = []) {
    return connection.query(
        'SELECT m.* FROM meter_readings m JOIN rooms r USING(room_id) WHERE reading_id=$1 FOR UPDATE OF r,m',
        params,
    );
}

async function findBillItemsForReviewMeter(connection, params = []) {
    return connection.query(
        "SELECT 1 FROM bill_items i JOIN bills b USING(bill_id) WHERE reading_id=$1 AND b.document_status<>'cancelled'",
        params,
    );
}

async function updateMeterReadingsForReviewMeter(connection, params = []) {
    return connection.query(
        `UPDATE meter_readings 
                 SET current_value = COALESCE($1, current_value),
                     status = $2,
                     reviewed_by_admin_id = $3,
                     reviewed_at = CURRENT_TIMESTAMP,
                     review_note = $4,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE reading_id = $5`,
        params,
    );
}
module.exports = {
    insertDormMeterPermissionsForSetMeterPermissions,
    findRoomsForListMeters,
    beginTransactionForSaveMeterBatch,
    insertMeterPhotoBatchesForSaveMeterBatch,
    findRoomsForSaveMeterBatch,
    findBillItemsForSaveMeterBatch,
    insertMeterReadingsForSaveMeterBatch,
    commitTransactionForSaveMeterBatch,
    rollbackTransactionForSaveMeterBatch,
    findMeterReadingsForReviewMeter,
    findBillItemsForReviewMeter,
    updateMeterReadingsForReviewMeter,
};

module.exports.getPermissions = (db, params) =>
    db.query(
        'SELECT utility_type,tenant_can_capture,tenant_can_record FROM dorm_meter_permissions WHERE dorm_id=$1',
        params,
    );

module.exports.findSavedPhoto = (db, params) =>
    db.query(
        `SELECT batch_id FROM meter_photo_batches WHERE batch_id=$1 AND dorm_id=$2 AND utility_type=$3 AND billing_month=$4
    AND taken_by_admin_id IS NOT NULL AND (room_id=$5 OR (room_id IS NULL AND floor=$6)) FOR SHARE`,
        params,
    );
module.exports.lockPhotoRooms = (db, params) =>
    db.query(
        'SELECT room_id FROM rooms WHERE dorm_id=$1 AND floor=$2 AND ($3::int IS NULL OR room_id=$3) ORDER BY room_id FOR UPDATE',
        params,
    );
