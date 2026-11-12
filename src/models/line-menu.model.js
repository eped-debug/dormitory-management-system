'use strict';
const authorization = require('./authorize-dorm.model');

async function latest(db, dorm, action, field, value) {
    return db.query(
        `SELECT * FROM audit_logs WHERE dorm_id=$1 AND action=$2
        AND ($3::text IS NULL OR new_data->>$3=$4) ORDER BY audit_log_id DESC LIMIT 1`,
        [dorm, action, field || null, value || null],
    );
}

async function actor(db, dormId, adminId) {
    const admin = (await authorization.findAdminsForAuthorizedorm(db, [adminId])).rows[0];
    const dorm = (await authorization.findDormsForAuthorizedorm(db, [dormId])).rows[0];
    if (!admin || !dorm) return null;
    if (admin.role === 'owner' && dorm.owner_admin_id === admin.admin_id)
        return { role: 'owner', permissions: {} };
    const membership = (await authorization.findDormMembershipsForAuthorizedorm(db, [dormId, adminId]))
        .rows[0];
    return membership ? { role: 'staff', permissions: membership } : null;
}

async function linkedUsers(db, dormId) {
    return db.query(
        `SELECT DISTINCT ON(new_data->>'line_user_id') new_data->>'line_user_id' AS user_id
        FROM audit_logs WHERE dorm_id=$1 AND action='line.menu.account_linked'
        ORDER BY new_data->>'line_user_id',audit_log_id DESC`,
        [dormId],
    );
}

module.exports = { latest, actor, linkedUsers };
