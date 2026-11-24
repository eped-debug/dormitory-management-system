'use strict';
const connection = require('./line-connection.model');
const event = connection.event;
async function lock(db, dorm) {
    await db.query('SELECT dorm_id FROM dorms WHERE dorm_id=$1 FOR UPDATE', [dorm]);
}
async function eligibleAdmin(db, dorm, admin) {
    return (
        (
            await db.query(
                `SELECT a.admin_id FROM admins a JOIN dorms d ON d.dorm_id=$1
        WHERE a.admin_id=$2 AND a.is_active AND d.is_active AND
        ((a.role='owner' AND d.owner_admin_id=a.admin_id) OR EXISTS
        (SELECT 1 FROM dorm_memberships m WHERE m.dorm_id=d.dorm_id AND m.admin_id=a.admin_id AND m.is_active))`,
                [dorm, admin],
            )
        ).rowCount > 0
    );
}
async function binding(db, dorm, admin) {
    return (
        (
            await db.query(
                `SELECT new_data FROM audit_logs WHERE dorm_id=$1 AND target_table='admins'
        AND target_id=$2 AND action='line.richmenu.binding' ORDER BY audit_log_id DESC LIMIT 1`,
                [dorm, admin],
            )
        ).rows[0]?.new_data || null
    );
}
async function bindings(db, dorm) {
    return (
        await db.query(
            `SELECT DISTINCT ON(target_id) target_id AS admin_id,new_data
        FROM audit_logs WHERE dorm_id=$1 AND action='line.richmenu.binding'
        AND target_table='admins' ORDER BY target_id,audit_log_id DESC`,
            [dorm],
        )
    ).rows;
}
async function approvedTenant(db, dorm, user) {
    return (
        (
            await db.query(
                `SELECT 1 FROM tenants t JOIN tenancies s ON s.tenant_id=t.tenant_id
        WHERE t.dorm_id=$1 AND s.ended_at IS NULL AND (t.line_liff_user_id=$2 OR t.line_oa_user_id=$2) LIMIT 1`,
                [dorm, user],
            )
        ).rowCount > 0
    );
}
async function users(db, dorm) {
    const tenants = (
        await db.query(
            `SELECT COALESCE(line_oa_user_id,line_liff_user_id) AS user_id
        FROM tenants WHERE dorm_id=$1`,
            [dorm],
        )
    ).rows;
    const bound = await bindings(db, dorm);
    const previous = (
        await db.query(
            `SELECT DISTINCT new_data->>'user_id' AS user_id FROM audit_logs
        WHERE dorm_id=$1 AND action='line.richmenu.sync'`,
            [dorm],
        )
    ).rows;
    return [
        ...new Set([
            ...tenants.map((x) => x.user_id),
            ...bound.map((x) => x.new_data.user_id),
            ...previous.map((x) => x.user_id),
        ]),
    ].filter((x) => /^U[0-9a-f]{32}$/.test(x || ''));
}
async function syncState(db, dorm, user) {
    return (
        await db.query(
            `SELECT new_data FROM audit_logs WHERE dorm_id=$1 AND action='line.richmenu.sync'
        AND new_data->>'user_id'=$2 ORDER BY audit_log_id DESC LIMIT 1`,
            [dorm, user],
        )
    ).rows[0]?.new_data;
}
async function pending(db) {
    return (
        await db.query(`SELECT dorm_id,new_data FROM (
        SELECT DISTINCT ON(dorm_id,new_data->>'user_id') dorm_id,new_data,audit_log_id
        FROM audit_logs WHERE action='line.richmenu.sync'
        ORDER BY dorm_id,new_data->>'user_id',audit_log_id DESC) latest
        WHERE new_data->>'status'='pending' AND COALESCE((new_data->>'attempt')::int,0)<10
        AND (new_data->>'retry_at')::timestamptz<=now() ORDER BY audit_log_id LIMIT 30`)
    ).rows;
}
async function challenge(db, dorm, hash) {
    return (
        await db.query(
            `SELECT * FROM audit_logs WHERE dorm_id=$1 AND action='line.richmenu.challenge'
        AND new_data->>'hash'=$2 ORDER BY audit_log_id DESC LIMIT 1 FOR UPDATE`,
            [dorm, hash],
        )
    ).rows[0];
}
async function tenantUser(db, table, id, dorm) {
    if (table === 'registrations')
        return (
            await db.query(
                `SELECT COALESCE(t.line_oa_user_id,t.line_liff_user_id) AS user_id
        FROM tenant_registrations r JOIN tenants t USING(tenant_id) WHERE r.registration_id=$1 AND r.dorm_id=$2`,
                [id, dorm],
            )
        ).rows[0]?.user_id;
    return (
        await db.query(
            `SELECT COALESCE(t.line_oa_user_id,t.line_liff_user_id) AS user_id
        FROM tenancies s JOIN tenants t USING(tenant_id) WHERE s.tenancy_id=$1 AND s.dorm_id=$2`,
            [id, dorm],
        )
    ).rows[0]?.user_id;
}
async function linkFeedback(db, dorm, admin) {
    return (
        await db.query(
            `SELECT action,new_data FROM audit_logs WHERE dorm_id=$1 AND target_table='admins' AND target_id=$2
        AND action IN('line.richmenu.link.error','line.richmenu.challenge','line.richmenu.binding')
        ORDER BY audit_log_id DESC LIMIT 1`,
            [dorm, admin],
        )
    ).rows[0];
}
module.exports = {
    linkFeedback,
    lock,
    event,
    eligibleAdmin,
    binding,
    bindings,
    approvedTenant,
    users,
    syncState,
    pending,
    challenge,
    tenantUser,
};
