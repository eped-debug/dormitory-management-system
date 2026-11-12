'use strict';
async function findDormsForGetPublicDorm(connection, params = []) {
    return connection.query(
        'SELECT dorm_id,name,address,phone FROM dorms WHERE dorm_id=$1 AND is_active',
        params,
    );
}

async function findTenantRegistrationsForGetPublicDorm(connection, params = []) {
    return connection.query(
        "SELECT room_id,room_number,floor,(status='vacant') AS is_vacant FROM rooms WHERE dorm_id=$1 ORDER BY floor,room_number",
        params,
    );
}

async function findDormDocumentRequirementsForGetPublicDorm(connection, params = []) {
    return connection.query(
        'SELECT requirement_id,(SELECT document_name FROM document_types dt WHERE dt.document_type_id=q.document_type_id) AS document_name,instructions,is_required FROM dorm_document_requirements q WHERE dorm_id=$1 AND is_active ORDER BY requirement_id',
        params,
    );
}

async function findTenantsForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT t.*,s.tenancy_id,s.started_at,r.room_id,r.room_number,r.floor,d.name AS dorm_name,d.address AS dorm_address,d.phone AS dorm_phone,d.promptpay_id,(SELECT default_water_billing FROM dorm_settings WHERE dorm_id=r.dorm_id) AS water_billing_type,COALESCE((SELECT tenant_can_record FROM dorm_meter_permissions WHERE dorm_id=d.dorm_id AND utility_type='electric'),false) AS electric_can_record,COALESCE(mp.tenant_can_record,false) AS water_can_record FROM tenants t JOIN tenancies s ON t.tenant_id=s.tenant_id AND s.ended_at IS NULL JOIN rooms r USING(room_id) JOIN dorms d ON d.dorm_id=t.dorm_id LEFT JOIN dorm_meter_permissions mp ON mp.dorm_id=d.dorm_id AND mp.utility_type='water' WHERE t.line_liff_user_id=$1 AND t.dorm_id=$2`,
        params,
    );
}

async function findTenantRegistrationsForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT tr.*,t.line_liff_user_id AS liff_user_id,t.full_name,t.phone,r.room_number,r.floor,d.name AS dorm_name FROM tenant_registrations tr JOIN tenants t ON t.tenant_id=tr.tenant_id JOIN rooms r ON r.room_id=tr.requested_room_id JOIN dorms d ON tr.dorm_id=d.dorm_id WHERE t.line_liff_user_id=$1 AND tr.dorm_id=$2 ORDER BY tr.created_at DESC,tr.registration_id DESC LIMIT 1`,
        params,
    );
}

async function findTenantRegistrationDocumentsForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT doc.*,(SELECT document_name FROM document_types WHERE document_type_id=q.document_type_id) AS document_name FROM tenant_registration_documents doc JOIN tenant_registrations tr USING(registration_id) JOIN tenants t ON t.tenant_id=tr.tenant_id JOIN dorm_document_requirements q ON q.requirement_id=doc.requirement_id WHERE t.line_liff_user_id=$1 AND tr.dorm_id=$2 ORDER BY doc.submitted_at DESC,doc.document_id DESC`,
        params,
    );
}

async function findBillsForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT b.*,(SELECT reason FROM audit_logs WHERE target_table='bills' AND target_id=b.bill_id AND action='invoice.disputed' AND dorm_id=t.dorm_id ORDER BY audit_log_id DESC LIMIT 1) AS dispute_reason,r.room_number,r.floor,d.name AS dorm_name,d.address AS dorm_address,d.phone AS dorm_phone,d.promptpay_id,t.full_name AS tenant_name,p.payment_proof_url,p.verify_status,p.review_note AS payment_review_note FROM bills b JOIN tenancies sty ON sty.tenancy_id=b.tenancy_id JOIN rooms r ON r.room_id=sty.room_id JOIN dorms d ON d.dorm_id=r.dorm_id JOIN tenants t ON t.tenant_id=sty.tenant_id LEFT JOIN LATERAL(SELECT * FROM payments WHERE bill_id=b.bill_id ORDER BY submitted_at DESC,payment_id DESC LIMIT 1) p ON true WHERE b.tenancy_id IN(SELECT tenancy_id FROM tenancies WHERE tenant_id=$1) AND b.document_status='issued' ORDER BY billing_month DESC`,
        params,
    );
}

async function findBillItemsForGetTenantPortal(connection, params = []) {
    return connection.query('SELECT * FROM bill_items WHERE bill_id=$1 ORDER BY bill_item_id', params);
}

async function findIssuesForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT i.*,COALESCE((SELECT action='issue.completion_requested' FROM audit_logs WHERE target_table='issues' AND target_id=i.issue_id AND action IN('issue.completion_requested','issue.update') ORDER BY audit_log_id DESC LIMIT 1),false) AS completion_requested,a.appointment_id,a.scheduled_at,a.status AS appointment_status,a.cancellation_reason AS appointment_note FROM issues i LEFT JOIN LATERAL(SELECT * FROM issue_appointments WHERE issue_id=i.issue_id ORDER BY created_at DESC,appointment_id DESC LIMIT 1) a ON true WHERE i.tenant_id=$1 ORDER BY reported_at DESC`,
        params,
    );
}

async function findAuditLogsForGetTenantPortal(connection, params = []) {
    return connection.query(
        `SELECT action,reason,created_at FROM audit_logs WHERE dorm_id=$1 AND target_table='issues' AND target_id=$2 AND action IN('issue.cancel_requested','issue.cancel_approved','issue.cancel_rejected') ORDER BY audit_log_id DESC LIMIT 1`,
        params,
    );
}

async function findMeterReadingsForGetTenantPortal(connection, params = []) {
    return connection.query(
        "SELECT DISTINCT m.* FROM meter_readings m JOIN tenancies s ON s.room_id=m.room_id WHERE s.tenant_id=$1 AND m.billing_month>=date_trunc('month',s.started_at)::date AND(s.ended_at IS NULL OR m.billing_month<=date_trunc('month',s.ended_at)::date) ORDER BY billing_month DESC,utility_type",
        params,
    );
}

async function findDormSettingsForRegisterTenant(connection, params = []) {
    return connection.query('SELECT * FROM dorm_settings WHERE dorm_id=$1', params);
}

async function findTenantsForRegisterTenant(connection, params = []) {
    return connection.query(
        'SELECT 1 FROM tenants t JOIN tenancies s USING(tenant_id) WHERE t.dorm_id=$1 AND t.line_liff_user_id=$2 AND ended_at IS NULL',
        params,
    );
}

async function findRoomsForRegisterTenant(connection, params = []) {
    return connection.query(
        'SELECT * FROM rooms WHERE dorm_id=$1 AND floor=$2 AND room_number=$3 FOR UPDATE',
        params,
    );
}

async function findDormDocumentRequirementsForRegisterTenant(connection, params = []) {
    return connection.query(
        'SELECT q.*,(SELECT document_name FROM document_types dt WHERE dt.document_type_id=q.document_type_id) AS document_name FROM dorm_document_requirements q WHERE dorm_id=$1 AND is_active',
        params,
    );
}

async function insertTenantRegistrationsForRegisterTenant(connection, params = []) {
    const [dorm, uid, name, phone, room, car, motorcycle] = params;
    const t = await connection.query(
        'INSERT INTO tenants(dorm_id,line_liff_user_id,full_name,phone) VALUES($1,$2,$3,$4) ON CONFLICT(dorm_id,line_liff_user_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone RETURNING tenant_id',
        [dorm, uid, name, phone],
    );
    if (
        (
            await connection.query(
                "SELECT 1 FROM tenant_registrations WHERE tenant_id=$1 AND status='pending'",
                [t.rows[0].tenant_id],
            )
        ).rowCount
    )
        throw require('../utils/errors').fail('มีคำขอลงทะเบียนที่รอตรวจสอบอยู่แล้ว', 409);
    return connection.query(
        'INSERT INTO tenant_registrations(dorm_id,tenant_id,requested_room_id,car_count,motorcycle_count) VALUES($1,$2,$3,$4,$5) RETURNING registration_id',
        [dorm, t.rows[0].tenant_id, room, car, motorcycle],
    );
}

async function insertTenantRegistrationDocumentsForRegisterTenant(connection, params = []) {
    return connection.query(
        `INSERT INTO tenant_registration_documents(dorm_id,registration_id,requirement_id,storage_key,original_filename) VALUES($1,$2,$3,$4,$5)`,
        params,
    );
}

async function findTenantRegistrationsForResubmitDocument(connection, params = []) {
    return connection.query(
        'SELECT tr.*,t.line_liff_user_id AS liff_user_id,t.full_name,t.phone FROM tenant_registrations tr JOIN tenants t ON t.tenant_id=tr.tenant_id WHERE tr.registration_id=$1 AND tr.dorm_id=$2 AND t.line_liff_user_id=$3 FOR UPDATE OF tr',
        params,
    );
}

async function findTenantRegistrationDocumentsForResubmitDocument(connection, params = []) {
    return connection.query(
        'SELECT * FROM tenant_registration_documents WHERE registration_id=$1 AND requirement_id=$2 ORDER BY attempt_no DESC LIMIT 1',
        params,
    );
}

async function insertTenantRegistrationDocumentsForResubmitDocument(connection, params = []) {
    return connection.query(
        `INSERT INTO tenant_registration_documents(dorm_id,registration_id,requirement_id,attempt_no,storage_key,original_filename) VALUES($1,$2,$3,$4,$5,$6)`,
        params,
    );
}

async function updateTenantRegistrationsForCancelRegistration(connection, params = []) {
    return connection.query(
        "UPDATE tenant_registrations tr SET status='cancelled',cancelled_at=now(),cancellation_reason=$1,cancelled_by_tenant_id=tr.tenant_id FROM tenants t WHERE t.tenant_id=tr.tenant_id AND tr.registration_id=$3 AND t.line_liff_user_id=$2 AND tr.dorm_id=$4 AND tr.status='pending' RETURNING registration_id",
        params,
    );
}

async function findIssuesForRespondToAppointment(connection, params = []) {
    return connection.query(
        `SELECT i.* FROM issues i JOIN tenants t USING(tenant_id) WHERE issue_id=$1 AND t.line_liff_user_id=$2 AND t.dorm_id=$3 FOR UPDATE OF i`,
        params,
    );
}

async function findIssueAppointmentsForRespondToAppointment(connection, params = []) {
    return connection.query(
        `SELECT * FROM issue_appointments WHERE issue_id=$1 AND appointment_id=$2 AND status IN('pending','confirmed') FOR UPDATE`,
        params,
    );
}

async function updateIssueAppointmentsForRespondToAppointment(connection, params = []) {
    return connection.query(
        `UPDATE issue_appointments SET status=$1::varchar,responded_by_tenant_id=$2,responded_at=now(),cancelled_at=CASE WHEN $1::text='cancelled' THEN now() ELSE NULL END,cancellation_reason=$3 WHERE appointment_id=$4`,
        params,
    );
}

async function findIssuesForRequestIssueCancellation(connection, params = []) {
    return connection.query(
        `SELECT i.* FROM issues i JOIN tenants t USING(tenant_id) WHERE issue_id=$1 AND t.line_liff_user_id=$2 AND t.dorm_id=$3 AND i.status IN('pending','in_progress')`,
        params,
    );
}

async function findTenantsForSubmitMeter(connection, params = []) {
    return connection.query(
        `SELECT s.*,r.dorm_id,(SELECT default_water_billing FROM dorm_settings WHERE dorm_id=r.dorm_id) AS water_billing_type,r.initial_water_value,r.initial_electric_value FROM tenants t JOIN tenancies s USING(tenant_id) JOIN rooms r USING(room_id) WHERE t.dorm_id=$1 AND t.line_liff_user_id=$2 AND s.ended_at IS NULL FOR UPDATE OF r`,
        params,
    );
}

async function findDormMeterPermissionsForSubmitMeter(connection, params = []) {
    return connection.query(
        'SELECT tenant_can_record FROM dorm_meter_permissions WHERE dorm_id=$1 AND utility_type=$2',
        params,
    );
}

async function findMeterReadingsForSubmitMeter(connection, params = []) {
    return connection.query(
        `SELECT current_value FROM meter_readings WHERE room_id=$1 AND utility_type=$2 AND billing_month<$3 AND status='confirmed' ORDER BY billing_month DESC LIMIT 1`,
        params,
    );
}

async function findMeterReadingsForSubmitMeter2(connection, params = []) {
    return connection.query(
        'SELECT * FROM meter_readings WHERE room_id=$1 AND utility_type=$2 AND billing_month=$3',
        params,
    );
}

async function insertMeterPhotoBatchesForSubmitMeter(connection, params = []) {
    return connection.query(
        'INSERT INTO meter_photo_batches(dorm_id,room_id,utility_type,billing_month,photo_url,taken_by_tenant_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING batch_id',
        params.slice(0, 6),
    );
}

async function insertMeterReadingsForSubmitMeter(connection, params = []) {
    return connection.query(
        `INSERT INTO meter_readings(room_id,utility_type,billing_month,period_start,period_end,previous_value,current_value,batch_id,submitted_by_tenant_id) VALUES($1,$2,$3,$3::date,$3::date+interval '1 month',$4,$5,$6,$7) ON CONFLICT(room_id,utility_type,billing_month) DO UPDATE SET previous_value=EXCLUDED.previous_value,current_value=EXCLUDED.current_value,batch_id=EXCLUDED.batch_id,status='pending_review',submitted_by_admin_id=NULL,submitted_by_tenant_id=EXCLUDED.submitted_by_tenant_id,reviewed_by_admin_id=NULL,reviewed_at=NULL,review_note=NULL`,
        params.slice(0, 7),
    );
}

async function findBillsForSubmitPaymentProof(connection, params = []) {
    return connection.query(
        `SELECT b.* FROM bills b JOIN tenancies s USING(tenancy_id) JOIN tenants t USING(tenant_id) WHERE b.bill_id=$1 AND t.line_liff_user_id=$2 AND t.dorm_id=$3 AND b.document_status='issued' AND b.payment_status='unpaid'`,
        params,
    );
}

async function findPaymentsForSubmitPaymentProof(connection, params = []) {
    return connection.query(
        "SELECT payment_id FROM payments WHERE slip_hash = $1 AND verify_status IN ('pending', 'verified')",
        params,
    );
}

async function beginTransactionForSubmitPaymentProof(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertPaymentsForSubmitPaymentProof(connection, params = []) {
    return connection.query(
        `INSERT INTO payments (bill_id, method, amount, paid_at, payment_proof_url, slip_hash, verify_status)
                     VALUES ($1, 'transfer', $2, COALESCE($3::timestamptz, CURRENT_TIMESTAMP), $4, $5, 'pending')`,
        params,
    );
}

async function updatePaymentsForSubmitPaymentProof(connection, params = []) {
    return connection.query(
        "UPDATE payments SET late_fee_amount=$1 WHERE bill_id=$2 AND verify_status='pending'",
        params,
    );
}

async function updateBillsForSubmitPaymentProof(connection, params = []) {
    return connection.query("UPDATE bills SET payment_status = 'pending_verify' WHERE bill_id = $1", params);
}

async function commitTransactionForSubmitPaymentProof(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForSubmitPaymentProof(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findTenantsForSubmitIssue(connection, params = []) {
    return connection.query(
        `
                SELECT t.tenant_id, sty.tenancy_id, sty.room_id
                FROM tenants t
                JOIN tenancies sty ON t.tenant_id = sty.tenant_id AND sty.ended_at IS NULL
                WHERE t.line_liff_user_id = $1 AND t.dorm_id = $2 FOR SHARE OF sty
            `,
        params,
    );
}

async function insertIssuesForSubmitIssue(connection, params = []) {
    return connection.query(
        `INSERT INTO issues (tenant_id, tenancy_id, room_id, category, description, image_url, priority, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
        params,
    );
}
module.exports = {
    findDormsForGetPublicDorm,
    findTenantRegistrationsForGetPublicDorm,
    findDormDocumentRequirementsForGetPublicDorm,
    findTenantsForGetTenantPortal,
    findTenantRegistrationsForGetTenantPortal,
    findTenantRegistrationDocumentsForGetTenantPortal,
    findBillsForGetTenantPortal,
    findBillItemsForGetTenantPortal,
    findIssuesForGetTenantPortal,
    findAuditLogsForGetTenantPortal,
    findMeterReadingsForGetTenantPortal,
    findDormSettingsForRegisterTenant,
    findTenantsForRegisterTenant,
    findRoomsForRegisterTenant,
    findDormDocumentRequirementsForRegisterTenant,
    insertTenantRegistrationsForRegisterTenant,
    insertTenantRegistrationDocumentsForRegisterTenant,
    findTenantRegistrationsForResubmitDocument,
    findTenantRegistrationDocumentsForResubmitDocument,
    insertTenantRegistrationDocumentsForResubmitDocument,
    updateTenantRegistrationsForCancelRegistration,
    findIssuesForRespondToAppointment,
    findIssueAppointmentsForRespondToAppointment,
    updateIssueAppointmentsForRespondToAppointment,
    findIssuesForRequestIssueCancellation,
    findTenantsForSubmitMeter,
    findDormMeterPermissionsForSubmitMeter,
    findMeterReadingsForSubmitMeter,
    findMeterReadingsForSubmitMeter2,
    insertMeterPhotoBatchesForSubmitMeter,
    insertMeterReadingsForSubmitMeter,
    findBillsForSubmitPaymentProof,
    findPaymentsForSubmitPaymentProof,
    beginTransactionForSubmitPaymentProof,
    insertPaymentsForSubmitPaymentProof,
    updatePaymentsForSubmitPaymentProof,
    updateBillsForSubmitPaymentProof,
    commitTransactionForSubmitPaymentProof,
    rollbackTransactionForSubmitPaymentProof,
    findTenantsForSubmitIssue,
    insertIssuesForSubmitIssue,
};

module.exports.activeAnnouncements = async (db, id, asOf = null) =>
    db.query(
        "SELECT announcement_id,title,message,effective_from,published_at FROM price_announcements WHERE dorm_id=$1 AND status='published' AND published_at<=now() AND (published_at AT TIME ZONE 'Asia/Bangkok')::date <= COALESCE($2::date,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date) AND COALESCE($2::date,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date) < (date_trunc('month',effective_from)+interval '1 month')::date ORDER BY published_at DESC",
        [id, asOf],
    );
