'use strict';
async function findBillsForNotification(connection, params = []) {
    return connection.query(
        `SELECT b.*,t.tenant_id FROM bills b JOIN tenancies s USING(tenancy_id) JOIN tenants t USING(tenant_id) WHERE b.bill_id=$1 AND document_status='issued' AND payment_status<>'paid'`,
        params,
    );
}

async function insertLineNotificationsForNotification(connection, params = []) {
    return connection.query(
        `INSERT INTO line_notifications(tenant_id,bill_id,notification_type,message_payload,dedupe_key,scheduled_at) VALUES($1,$2,'invoice',$3,$4,$5) ON CONFLICT(dedupe_key) DO UPDATE SET status=CASE WHEN line_notifications.status='failed' THEN 'pending'::notification_status_type ELSE line_notifications.status END RETURNING *`,
        params,
    );
}

async function findLineNotificationsForNotification(connection, params = []) {
    return connection.query(`SELECT * FROM line_notifications WHERE notification_id=$1 FOR UPDATE`, params);
}

async function findTenantsForNotification(connection, params = []) {
    return connection.query(
        `SELECT t.*,l.access_token_encrypted FROM tenants t LEFT JOIN line_oa_channels l ON l.dorm_id=t.dorm_id AND l.is_active WHERE t.tenant_id=$1`,
        params,
    );
}

async function findIssueAppointmentsForNotification(connection, params = []) {
    return connection.query(
        `SELECT a.status,i.status AS issue_status FROM issue_appointments a JOIN issues i USING(issue_id) WHERE a.appointment_id=$1`,
        params,
    );
}

async function findPriceAnnouncementsForNotification(connection, params = []) {
    return connection.query('SELECT status FROM price_announcements WHERE announcement_id=$1', params);
}

async function findBillsForNotification2(connection, params = []) {
    return connection.query(
        `SELECT b.*,r.room_number,d.name AS dorm_name FROM bills b JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) JOIN dorms d ON d.dorm_id=r.dorm_id WHERE bill_id=$1 FOR SHARE OF b`,
        params,
    );
}

async function updateLineNotificationsForNotification(connection, params = []) {
    return connection.query(
        `UPDATE line_notifications SET message_payload=message_payload || $1::jsonb WHERE notification_id=$2`,
        params,
    );
}

async function updateLineNotificationsForNotification2(connection, params = []) {
    return connection.query(
        `UPDATE line_notifications SET status='sent',sent_at=now(),attempt_count=attempt_count+1,error_message=NULL WHERE notification_id=$1`,
        params,
    );
}

async function updateLineNotificationsForNotification3(connection, params = []) {
    return connection.query(
        `UPDATE line_notifications SET status='failed',sent_at=NULL,attempt_count=attempt_count+1,error_message=$1 WHERE notification_id=$2`,
        params,
    );
}

async function updateStaffInvitationsForNotification(connection, params = []) {
    return connection.query(
        `UPDATE staff_invitations SET status='expired' WHERE status='pending' AND expires_at<=now()`,
        params,
    );
}

async function findDormSettingsForNotification(connection, params = []) {
    return connection.query(
        `SELECT b.bill_id,ds.invoice_send_time,to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok','YYYY-MM-DD') AS today FROM dorm_settings ds JOIN rooms r ON r.dorm_id=ds.dorm_id JOIN tenancies s ON s.room_id=r.room_id JOIN bills b ON b.tenancy_id=s.tenancy_id JOIN dorms d ON d.dorm_id=ds.dorm_id WHERE ds.invoice_auto_send AND d.is_active AND b.document_status='issued' AND b.payment_status='unpaid' AND extract(day FROM CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')=least(ds.invoice_send_day,extract(day FROM date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')+interval '1 month - 1 day')) AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::time>=ds.invoice_send_time AND b.billing_month<=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date`,
        params,
    );
}

async function findLineNotificationsForNotification2(connection, params = []) {
    return connection.query(
        `SELECT notification_id FROM line_notifications WHERE status='pending' AND scheduled_at<=now() ORDER BY scheduled_at LIMIT 10`,
        params,
    );
}
module.exports = {
    findBillsForNotification,
    insertLineNotificationsForNotification,
    findLineNotificationsForNotification,
    findTenantsForNotification,
    findIssueAppointmentsForNotification,
    findPriceAnnouncementsForNotification,
    findBillsForNotification2,
    updateLineNotificationsForNotification,
    updateLineNotificationsForNotification2,
    updateLineNotificationsForNotification3,
    updateStaffInvitationsForNotification,
    findDormSettingsForNotification,
    findLineNotificationsForNotification2,
};
