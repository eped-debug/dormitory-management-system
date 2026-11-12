'use strict';

async function lockInvoiceNotifications(db, id) {
    return db.query('SELECT notification_id FROM line_notifications WHERE bill_id=$1 FOR UPDATE', [id]);
}

async function lockBill(db, id) {
    return db.query('SELECT * FROM bills WHERE bill_id=$1 FOR UPDATE', [id]);
}

async function hasAcceptedPayment(db, id) {
    return db.query(
        "SELECT payment_id FROM payments WHERE bill_id=$1 AND verify_status IN ('pending','verified')",
        [id],
    );
}

async function cancelBill(db, id, reason) {
    await db.query(
        "UPDATE bills SET document_status='cancelled',cancelled_at=CURRENT_TIMESTAMP,cancellation_reason=$2 WHERE bill_id=$1",
        [id, reason],
    );
    await db.query(
        "UPDATE line_notifications SET status='failed',error_message='ใบแจ้งหนี้ถูกยกเลิก' WHERE bill_id=$1 AND status<>'sent'",
        [id],
    );
}

async function lockTenantBill(db, id, user, dorm) {
    return db.query(
        `SELECT b.*,s.tenant_id FROM bills b JOIN tenancies s USING(tenancy_id)
        JOIN tenants t USING(tenant_id) WHERE b.bill_id=$1 AND t.line_liff_user_id=$2 AND t.dorm_id=$3 FOR UPDATE OF b`,
        [id, user, dorm],
    );
}

async function latestRequest(db, dorm, table, id, action) {
    return db.query(
        `SELECT audit_log_id,reason,created_at,action FROM audit_logs
        WHERE dorm_id=$1 AND target_table=$2 AND target_id=$3 AND action=ANY($4::text[])
        ORDER BY audit_log_id DESC LIMIT 1`,
        [dorm, table, id, Array.isArray(action) ? action : [action]],
    );
}

async function lockTenantIssue(db, id, user, dorm) {
    return db.query(
        `SELECT i.* FROM issues i JOIN tenants t USING(tenant_id)
        WHERE i.issue_id=$1 AND t.line_liff_user_id=$2 AND t.dorm_id=$3 FOR UPDATE OF i`,
        [id, user, dorm],
    );
}

async function completeIssue(db, id, photo) {
    await db.query(
        "UPDATE issues SET after_image_url=$2,status='done',resolved_at=CURRENT_TIMESTAMP WHERE issue_id=$1",
        [id, photo],
    );
    await db.query(
        "UPDATE issue_appointments SET status='completed',completed_at=now() WHERE issue_id=$1 AND status='confirmed'",
        [id],
    );
    await db.query(
        "UPDATE issue_appointments SET status='cancelled',cancelled_at=now(),cancellation_reason='ผู้เช่ายืนยันซ่อมเสร็จแล้ว' WHERE issue_id=$1 AND status='pending'",
        [id],
    );
}

module.exports = {
    lockInvoiceNotifications,
    lockBill,
    hasAcceptedPayment,
    cancelBill,
    lockTenantBill,
    latestRequest,
    lockTenantIssue,
    completeIssue,
};
