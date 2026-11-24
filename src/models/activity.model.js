'use strict';
const access = require('./authorize-dorm.model');
async function scope(db, dorm, admin) {
    const d = (await access.findDormsForAuthorizedorm(db, [dorm])).rows[0];
    if (!d) return null;
    if (
        d.owner_admin_id === admin.admin_id &&
        (await access.findAdminsForAuthorizedorm(db, [admin.admin_id])).rows[0]?.role === 'owner'
    )
        return { owner: true, permissions: {} };
    const m = (await access.findDormMembershipsForAuthorizedorm(db, [dorm, admin.admin_id])).rows[0];
    return m ? { owner: false, permissions: m } : null;
}
async function tenant(db, dorm, user) {
    return (
        await db.query('SELECT tenant_id FROM tenants WHERE dorm_id=$1 AND line_liff_user_id=$2', [
            dorm,
            user,
        ])
    ).rows[0]?.tenant_id;
}
async function record(db, context, module, summary, details) {
    await db.query(
        `INSERT INTO audit_logs(dorm_id,actor_type,admin_id,tenant_id,action,target_table,target_id,new_data)
        VALUES($1,$2,$3,$4,'activity.change',$5,$6,$7)`,
        [
            context.dormId,
            context.actor ? 'admin' : context.auditTenantId ? 'tenant' : 'system',
            context.actor?.admin_id || null,
            context.actor ? null : context.auditTenantId || null,
            details.table,
            details.id,
            JSON.stringify({ module, summary, fields: details.fields, changes: details.changes }),
        ],
    );
}
async function list(db, dorm, modules, before, limit) {
    return (
        await db.query(
            `SELECT a.audit_log_id,a.created_at,a.actor_type,a.target_table,a.target_id,
        COALESCE(ad.full_name,t.full_name,CASE WHEN a.actor_type='system' THEN 'ระบบ' ELSE 'บัญชีเดิม' END) AS actor_name,
        a.new_data->>'module' AS module,a.new_data->>'summary' AS summary,
        a.new_data->'fields' AS fields,a.new_data->'changes' AS changes
        FROM audit_logs a LEFT JOIN admins ad ON ad.admin_id=a.admin_id LEFT JOIN tenants t ON t.tenant_id=a.tenant_id
        WHERE a.dorm_id=$1 AND a.action='activity.change' AND a.new_data->>'module'=ANY($2::text[])
        AND ($3::int IS NULL OR a.audit_log_id<$3) ORDER BY a.audit_log_id DESC LIMIT $4`,
            [dorm, modules, before, limit],
        )
    ).rows;
}
async function counts(db, dorm) {
    return (
        await db.query(
            `SELECT
        (SELECT count(*)::int FROM tenant_registrations WHERE dorm_id=$1 AND status='pending') AS registrations,
        (SELECT count(*)::int FROM payments p JOIN bills b USING(bill_id) JOIN tenancies s USING(tenancy_id)
            WHERE s.dorm_id=$1 AND p.verify_status='pending' AND b.document_status<>'cancelled') AS payments,
        (SELECT count(*)::int FROM issues i JOIN rooms r USING(room_id) WHERE r.dorm_id=$1 AND i.status='pending') AS repairs`,
            [dorm],
        )
    ).rows[0];
}
module.exports = { scope, tenant, record, list, counts };
