'use strict';
async function findIssuesForListIssues(connection, params = []) {
    return connection.query(
        `SELECT i.*,COALESCE((SELECT action='issue.completion_requested' FROM audit_logs WHERE target_table='issues' AND target_id=i.issue_id AND action IN('issue.completion_requested','issue.update') ORDER BY audit_log_id DESC LIMIT 1),false) AS completion_requested,r.room_number,r.floor,t.full_name AS tenant_name,t.phone AS tenant_phone,a.appointment_id,a.scheduled_at,a.status AS appointment_status,a.cancellation_reason AS appointment_note FROM issues i JOIN rooms r USING(room_id) JOIN tenants t USING(tenant_id) LEFT JOIN LATERAL(SELECT * FROM issue_appointments WHERE issue_id=i.issue_id ORDER BY created_at DESC,appointment_id DESC LIMIT 1) a ON true WHERE r.dorm_id=$1 ORDER BY i.reported_at DESC`,
        params,
    );
}

async function findIssuesForUpdateIssue(connection, params = []) {
    return connection.query('SELECT * FROM issues WHERE issue_id=$1 FOR UPDATE', params);
}

async function updateIssuesForUpdateIssue(connection, params = []) {
    return connection.query(
        `UPDATE issues SET status=$1::issue_status_type,started_at=CASE WHEN $1::text IN('in_progress','done') THEN COALESCE(started_at,now()) ELSE NULL END,resolved_at=CASE WHEN $1::text='done' THEN now() ELSE NULL END,cancelled_at=CASE WHEN $1::text='cancelled' THEN now() ELSE NULL END,cancellation_reason=CASE WHEN $1::text='cancelled' THEN $2 ELSE NULL END,cancelled_by_admin_id=CASE WHEN $1::text='cancelled' THEN $3::int ELSE NULL END,assigned_admin_id=$3::int WHERE issue_id=$4`,
        params,
    );
}

async function updateIssueAppointmentsForUpdateIssue(connection, params = []) {
    return connection.query(
        `UPDATE issue_appointments SET status='superseded',superseded_at=now() WHERE issue_id=$1 AND status IN('pending','confirmed')`,
        params,
    );
}

async function insertIssueAppointmentsForUpdateIssue(connection, params = []) {
    return connection.query(
        'INSERT INTO issue_appointments(issue_id,scheduled_at,created_by_admin_id) VALUES($1,$2,$3) RETURNING appointment_id',
        params,
    );
}

async function insertLineNotificationsForUpdateIssue(connection, params = []) {
    return connection.query(
        `INSERT INTO line_notifications(tenant_id,issue_id,appointment_id,notification_type,dedupe_key,message_payload) VALUES($1,$2,$3,'repair',$4,$5)`,
        params,
    );
}

async function updateIssueAppointmentsForUpdateIssue2(connection, params = []) {
    return connection.query(
        `UPDATE issue_appointments SET status='cancelled',cancelled_at=now(),cancellation_reason=$1 WHERE issue_id=$2 AND status IN('pending','confirmed')`,
        params,
    );
}

async function findAuditLogsForListIssueRequests(connection, params = []) {
    return connection.query(
        `SELECT a.*,i.issue_id,r.room_number FROM audit_logs a
LEFT JOIN issue_appointments ap ON a.target_table='issue_appointments' AND ap.appointment_id=a.target_id
JOIN issues i ON i.issue_id=CASE WHEN a.target_table='issues' THEN a.target_id ELSE ap.issue_id END
JOIN rooms r ON r.room_id=i.room_id
WHERE a.dorm_id=$1 AND i.status NOT IN('done','cancelled') AND (
 (a.action='issue.cancel_requested' AND NOT EXISTS(SELECT 1 FROM audit_logs later WHERE later.target_table='issues' AND later.target_id=a.target_id AND later.action IN('issue.cancel_requested','issue.cancel_approved','issue.cancel_rejected') AND later.audit_log_id>a.audit_log_id))
 OR (a.action IN('appointment.reschedule','appointment.cancel_requested') AND ap.status='cancelled' AND NOT EXISTS(SELECT 1 FROM issue_appointments newer WHERE newer.issue_id=i.issue_id AND newer.appointment_id>ap.appointment_id))
) ORDER BY a.created_at DESC LIMIT 100`,
        params,
    );
}

async function findIssuesForReviewCancellationRequest(connection, params = []) {
    return connection.query('SELECT * FROM issues WHERE issue_id=$1 FOR UPDATE', params);
}

async function findAuditLogsForReviewCancellationRequest(connection, params = []) {
    return connection.query(
        `SELECT * FROM audit_logs WHERE target_table='issues' AND target_id=$1 AND dorm_id=$2 AND action IN('issue.cancel_requested','issue.cancel_approved','issue.cancel_rejected') ORDER BY audit_log_id DESC LIMIT 1`,
        params,
    );
}

async function updateIssuesForReviewCancellationRequest(connection, params = []) {
    return connection.query(
        `UPDATE issues SET status='cancelled',started_at=NULL,cancelled_at=now(),cancellation_reason=$1,cancelled_by_admin_id=$2 WHERE issue_id=$3`,
        params,
    );
}

async function updateIssueAppointmentsForReviewCancellationRequest(connection, params = []) {
    return connection.query(
        `UPDATE issue_appointments SET status='cancelled',cancelled_at=now(),cancellation_reason=$1 WHERE issue_id=$2 AND status IN('pending','confirmed')`,
        params,
    );
}
async function findAppointmentForLineConfirm(connection, params = []) {
    return connection.query(
        `SELECT a.appointment_id,a.status AS appointment_status,i.status AS issue_status,t.tenant_id
         FROM issue_appointments a
         JOIN issues i USING(issue_id)
         JOIN tenants t USING(tenant_id)
         WHERE a.appointment_id=$1 AND t.dorm_id=$2 AND t.line_oa_user_id=$3
         FOR UPDATE OF a,i,t`,
        params,
    );
}

async function confirmAppointmentForLine(connection, params = []) {
    return connection.query(
        `UPDATE issue_appointments SET status='confirmed',responded_by_tenant_id=$1,responded_at=now()
         WHERE appointment_id=$2 AND status='pending'`,
        params,
    );
}
module.exports = {
    findAppointmentForLineConfirm,
    confirmAppointmentForLine,
    findIssuesForListIssues,
    findIssuesForUpdateIssue,
    updateIssuesForUpdateIssue,
    updateIssueAppointmentsForUpdateIssue,
    insertIssueAppointmentsForUpdateIssue,
    insertLineNotificationsForUpdateIssue,
    updateIssueAppointmentsForUpdateIssue2,
    findAuditLogsForListIssueRequests,
    findIssuesForReviewCancellationRequest,
    findAuditLogsForReviewCancellationRequest,
    updateIssuesForReviewCancellationRequest,
    updateIssueAppointmentsForReviewCancellationRequest,
};
