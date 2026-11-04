'use strict';
async function findTenantRegistrationsForReturnRegistrationDocuments(connection, params = []) {
    return connection.query(
        'SELECT tr.*,t.line_liff_user_id AS liff_user_id,t.full_name,t.phone FROM tenant_registrations tr JOIN tenants t ON t.tenant_id=tr.tenant_id WHERE tr.registration_id=$1 FOR UPDATE OF tr,t',
        params,
    );
}

async function updateTenantRegistrationsForReturnRegistrationDocuments(connection, params = []) {
    return connection.query(
        'UPDATE tenant_registrations SET review_note=$1 WHERE registration_id=$2',
        params,
    );
}

async function updateTenantRegistrationDocumentsForReturnRegistrationDocuments(connection, params = []) {
    return connection.query(
        `UPDATE tenant_registration_documents SET review_status='needs_correction',reviewed_by_admin_id=$1,reviewed_at=now(),review_note=$2 WHERE registration_id=$3 AND review_status IN('pending','approved')`,
        params,
    );
}

async function findTenanciesForMoveTenant(connection, params = []) {
    return connection.query('SELECT * FROM tenancies WHERE tenancy_id=$1 FOR UPDATE', params);
}

async function findRoomsForMoveTenant(connection, params = []) {
    return connection.query(
        'SELECT * FROM rooms WHERE room_id=ANY($1::int[]) ORDER BY room_id FOR UPDATE',
        params,
    );
}

async function findRoomTypePricesForMoveTenant(connection, params = []) {
    await connection.query('SELECT room_type_id FROM room_types WHERE room_type_id=$1 FOR SHARE', [
        params[0],
    ]);
    return connection.query(
        `SELECT price FROM room_type_prices WHERE room_type_id=$1 AND effective_from<= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date ORDER BY effective_from DESC LIMIT 1`,
        params,
    );
}

async function updateTenanciesForMoveTenant(connection, params = []) {
    return connection.query('UPDATE tenancies SET ended_at=CURRENT_DATE WHERE tenancy_id=$1', params);
}

async function updateRoomsForMoveTenant(connection, params = []) {
    return connection.query(`UPDATE rooms SET status='vacant' WHERE room_id=$1`, params);
}

async function insertTenanciesForMoveTenant(connection, params = []) {
    return connection.query(
        `INSERT INTO tenancies(tenant_id,room_id,started_at,car_count,motorcycle_count,dorm_id) VALUES($1,$2,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date,$3,$4,(SELECT dorm_id FROM rooms WHERE room_id=$2)) RETURNING tenancy_id`,
        params,
    );
}

async function updateRoomsForMoveTenant2(connection, params = []) {
    return connection.query(`UPDATE rooms SET status='occupied' WHERE room_id=$1`, params);
}

async function updateTenantsForUpdateTenant(connection, params = []) {
    return connection.query(
        'UPDATE tenants SET full_name=$1,phone=$2,address=$3 WHERE tenant_id=$4 AND dorm_id=$5 RETURNING tenant_id',
        params,
    );
}

async function findTenantsForListTenants(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    t.tenant_id, t.dorm_id, t.full_name, t.phone, t.address, t.line_liff_user_id AS liff_user_id, t.line_oa_user_id AS oa_user_id,
                    sty.tenancy_id, sty.started_at, sty.car_count, sty.motorcycle_count,
                    r.room_id, r.room_number, r.floor,
                    COALESCE(trp.rent_amount, 0) as rent_amount,
                    COALESCE(docs.doc_list, '[]'::json) as documents
                FROM tenants t
                JOIN tenancies sty ON t.tenant_id = sty.tenant_id AND sty.ended_at IS NULL
                JOIN rooms r ON sty.room_id = r.room_id
                LEFT JOIN LATERAL (
                    SELECT price AS rent_amount FROM room_type_prices
                    WHERE room_type_id=r.room_type_id AND effective_from<=sty.started_at
                    ORDER BY effective_from DESC LIMIT 1
                ) trp ON true
                LEFT JOIN LATERAL (
                    SELECT json_agg(json_build_object(
                        'document_id', trd.document_id,
                        'name', (SELECT document_name FROM document_types WHERE document_type_id=ddr.document_type_id),
                        'storage_key', trd.storage_key,
                        'review_status', trd.review_status,
                        'review_note', trd.review_note
                    )) as doc_list
                    FROM tenant_registrations tr
                    JOIN tenant_registration_documents trd ON tr.registration_id = trd.registration_id
                    JOIN dorm_document_requirements ddr ON trd.requirement_id = ddr.requirement_id
                    WHERE tr.tenancy_id = sty.tenancy_id
                ) docs ON true
                WHERE t.dorm_id = $1
                ORDER BY r.floor ASC, r.room_number ASC
            `,
        params,
    );
}

async function findTenantRegistrationsForListRegistrations(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    tr.registration_id, tr.dorm_id, t.line_liff_user_id AS liff_user_id, t.full_name, t.phone,
                    tr.requested_room_id, tr.car_count, tr.motorcycle_count, tr.status, tr.created_at,
                    r.room_number, r.floor,
                    COALESCE(docs.doc_list, '[]'::json) as documents
                FROM tenant_registrations tr
                JOIN tenants t ON t.tenant_id=tr.tenant_id
                JOIN rooms r ON tr.requested_room_id = r.room_id
                LEFT JOIN LATERAL (
                    SELECT json_agg(json_build_object(
                        'document_id', trd.document_id,
                        'requirement_id', trd.requirement_id,
                        'name', (SELECT document_name FROM document_types WHERE document_type_id=ddr.document_type_id),
                        'storage_key', trd.storage_key,
                        'original_filename', trd.original_filename,
                        'review_status', trd.review_status,
                        'review_note', trd.review_note
                    )) as doc_list
                    FROM tenant_registration_documents trd
                    JOIN dorm_document_requirements ddr ON trd.requirement_id = ddr.requirement_id
                    WHERE trd.registration_id = tr.registration_id
                ) docs ON true
                WHERE tr.dorm_id = $1 AND tr.status = 'pending'
                ORDER BY tr.created_at DESC
            `,
        params,
    );
}

async function beginTransactionForApproveRegistration(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function findTenantRegistrationsForApproveRegistration(connection, params = []) {
    return connection.query(
        'SELECT tr.*,t.line_liff_user_id AS liff_user_id,t.full_name,t.phone FROM tenant_registrations tr JOIN tenants t ON t.tenant_id=tr.tenant_id WHERE tr.registration_id=$1 FOR UPDATE OF tr,t',
        params,
    );
}

async function findRoomsForApproveRegistration(connection, params = []) {
    return connection.query('SELECT * FROM rooms WHERE room_id = $1 FOR UPDATE', params);
}

async function findDormDocumentRequirementsForApproveRegistration(connection, params = []) {
    return connection.query(
        `SELECT 1 FROM dorm_document_requirements q WHERE q.dorm_id=$1 AND q.is_active AND q.is_required AND NOT EXISTS(SELECT 1 FROM tenant_registration_documents doc WHERE doc.registration_id=$2 AND doc.requirement_id=q.requirement_id AND doc.review_status IN ('pending','approved'))`,
        params,
    );
}

async function findTenantsForApproveRegistration(connection, params = []) {
    return connection.query(
        'SELECT tenant_id FROM tenants WHERE dorm_id = $1 AND line_liff_user_id = $2',
        params,
    );
}

async function updateTenantsForApproveRegistration(connection, params = []) {
    return connection.query(
        'UPDATE tenants SET full_name = $1, phone = $2, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $3',
        params,
    );
}

async function insertTenantsForApproveRegistration(connection, params = []) {
    return connection.query(
        `INSERT INTO tenants (dorm_id, line_liff_user_id, full_name, phone)
                         VALUES ($1, $2, $3, $4) RETURNING tenant_id`,
        params,
    );
}

async function insertTenanciesForApproveRegistration(connection, params = []) {
    return connection.query(
        `INSERT INTO tenancies (tenant_id, room_id, started_at, car_count, motorcycle_count,dorm_id)
                     VALUES ($1,$2,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date,$3,$4,(SELECT dorm_id FROM rooms WHERE room_id=$2)) RETURNING tenancy_id`,
        params,
    );
}

async function findRoomTypePricesForApproveRegistration(connection, params = []) {
    await connection.query('SELECT room_type_id FROM room_types WHERE room_type_id=$1 FOR SHARE', [
        params[0],
    ]);
    return connection.query(
        `SELECT price FROM room_type_prices 
                     WHERE room_type_id = $1 AND effective_from <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date 
                     ORDER BY effective_from DESC LIMIT 1`,
        params,
    );
}

async function updateRoomsForApproveRegistration(connection, params = []) {
    return connection.query(
        "UPDATE rooms SET status = 'occupied', updated_at = CURRENT_TIMESTAMP WHERE room_id = $1",
        params,
    );
}

async function updateTenantRegistrationsForApproveRegistration(connection, params = []) {
    return connection.query(
        `UPDATE tenant_registrations 
                     SET status = 'approved', reviewed_by_admin_id = $1, reviewed_at = CURRENT_TIMESTAMP, tenancy_id = $2
                     WHERE registration_id = $3`,
        params,
    );
}

async function updateTenantRegistrationDocumentsForApproveRegistration(connection, params = []) {
    return connection.query(
        `UPDATE tenant_registration_documents 
                     SET review_status = 'approved', reviewed_by_admin_id = $1, reviewed_at = CURRENT_TIMESTAMP
                     WHERE registration_id = $2 AND review_status = 'pending'`,
        params,
    );
}

async function commitTransactionForApproveRegistration(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForApproveRegistration(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findTenanciesForCheckoutTenant(connection, params = []) {
    return connection.query('SELECT room_id FROM tenancies WHERE tenancy_id = $1', params);
}

async function updateTenanciesForCheckoutTenant(connection, params = []) {
    return connection.query('UPDATE tenancies SET ended_at = CURRENT_DATE WHERE tenancy_id = $1', params);
}

async function updateRoomsForCheckoutTenant(connection, params = []) {
    return connection.query("UPDATE rooms SET status = 'vacant' WHERE room_id = $1", params);
}
module.exports = {
    findTenantRegistrationsForReturnRegistrationDocuments,
    updateTenantRegistrationsForReturnRegistrationDocuments,
    updateTenantRegistrationDocumentsForReturnRegistrationDocuments,
    findTenanciesForMoveTenant,
    findRoomsForMoveTenant,
    findRoomTypePricesForMoveTenant,
    updateTenanciesForMoveTenant,
    updateRoomsForMoveTenant,
    insertTenanciesForMoveTenant,
    updateRoomsForMoveTenant2,
    updateTenantsForUpdateTenant,
    findTenantsForListTenants,
    findTenantRegistrationsForListRegistrations,
    beginTransactionForApproveRegistration,
    findTenantRegistrationsForApproveRegistration,
    findRoomsForApproveRegistration,
    findDormDocumentRequirementsForApproveRegistration,
    findTenantsForApproveRegistration,
    updateTenantsForApproveRegistration,
    insertTenantsForApproveRegistration,
    insertTenanciesForApproveRegistration,
    findRoomTypePricesForApproveRegistration,
    updateRoomsForApproveRegistration,
    updateTenantRegistrationsForApproveRegistration,
    updateTenantRegistrationDocumentsForApproveRegistration,
    commitTransactionForApproveRegistration,
    rollbackTransactionForApproveRegistration,
    findTenanciesForCheckoutTenant,
    updateTenanciesForCheckoutTenant,
    updateRoomsForCheckoutTenant,
};
