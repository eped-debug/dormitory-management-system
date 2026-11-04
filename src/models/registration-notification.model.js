'use strict';
async function queue(db, context, registration, status, note, messages) {
    const crypto = require('node:crypto');
    const version = (
        await db.query(
            'SELECT COALESCE(max(document_id),0) AS version FROM tenant_registration_documents WHERE registration_id=$1',
            [registration.registration_id],
        )
    ).rows[0].version;
    const key =
        'documents:' +
        version +
        ':registration:' +
        registration.registration_id +
        ':' +
        status +
        ':' +
        crypto
            .createHash('sha256')
            .update(note || '')
            .digest('hex');
    const existing = (
        await db.query(
            "SELECT audit_log_id FROM audit_logs WHERE dorm_id=$1 AND action='registration.notification.queued' AND new_data->>'key'=$2",
            [registration.dorm_id, key],
        )
    ).rows[0];
    if (existing) return existing.audit_log_id;
    return (
        await db.query(
            "INSERT INTO audit_logs(dorm_id,actor_type,admin_id,action,target_table,target_id,new_data) VALUES($1,'admin',$2,'registration.notification.queued','tenant_registrations',$3,$4) RETURNING audit_log_id",
            [
                registration.dorm_id,
                context.actor.admin_id,
                registration.registration_id,
                JSON.stringify({
                    key,
                    recipient: registration.liff_user_id,
                    messages,
                    retry_key: crypto.randomUUID(),
                    status,
                }),
            ],
        )
    ).rows[0].audit_log_id;
}
async function pending(db) {
    return (
        await db.query(
            "SELECT q.audit_log_id FROM audit_logs q LEFT JOIN LATERAL(SELECT a.new_data FROM audit_logs a WHERE a.action='registration.notification.attempt' AND a.new_data->>'job_id'=q.audit_log_id::text ORDER BY a.audit_log_id DESC LIMIT 1) last ON true WHERE q.action='registration.notification.queued' AND COALESCE(last.new_data->>'sent','false')='false' AND COALESCE((last.new_data->>'attempt')::int,0)<5 AND (last.new_data IS NULL OR (last.new_data->>'retry_at')::timestamptz<=now()) ORDER BY q.audit_log_id LIMIT 10",
        )
    ).rows;
}
async function lock(db, id) {
    return (
        await db.query(
            "SELECT * FROM audit_logs WHERE audit_log_id=$1 AND action='registration.notification.queued' FOR UPDATE SKIP LOCKED",
            [id],
        )
    ).rows[0];
}
async function last(db, id) {
    return (
        await db.query(
            "SELECT new_data FROM audit_logs WHERE action='registration.notification.attempt' AND new_data->>'job_id'=$1 ORDER BY audit_log_id DESC LIMIT 1",
            [String(id)],
        )
    ).rows[0]?.new_data;
}
module.exports = { queue, pending, lock, last };
