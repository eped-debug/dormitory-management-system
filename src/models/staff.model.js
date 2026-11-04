'use strict';
async function updateStaffInvitationsForInviteStaff(connection, params = []) {
    return connection.query(
        `UPDATE staff_invitations SET status='expired' WHERE dorm_id=$1 AND status='pending' AND expires_at<=now()`,
        params,
    );
}

async function findDormSettingsForInviteStaff(connection, params = []) {
    return connection.query('SELECT staff_invitation_valid_days FROM dorm_settings WHERE dorm_id=$1', params);
}

async function insertStaffInvitationsForInviteStaff(connection, params = []) {
    const r = await connection.query(
        "INSERT INTO staff_invitations(dorm_id,invited_by_admin_id,email,token_hash,expires_at) VALUES($1,$2,$3,$4,now()+$5::int*interval '1 day') RETURNING invitation_id",
        [...params.slice(0, 4), params[5]],
    );
    await require('./permission-rows').setPermissions(
        connection,
        'staff_invitation_permissions',
        'invitation_id',
        r.rows[0].invitation_id,
        JSON.parse(params[4]),
    );
    return r;
}

async function findDormMembershipsForCreatePasswordReset(connection, params = []) {
    return connection.query(
        'SELECT admin_id FROM dorm_memberships WHERE membership_id=$1 AND dorm_id=$2',
        params,
    );
}

async function updatePasswordResetTokensForCreatePasswordReset(connection, params = []) {
    return connection.query(
        'UPDATE password_reset_tokens SET revoked_at=now() WHERE admin_id=$1 AND used_at IS NULL AND revoked_at IS NULL',
        params,
    );
}

async function insertPasswordResetTokensForCreatePasswordReset(connection, params = []) {
    return connection.query(
        `INSERT INTO password_reset_tokens(admin_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 minutes')`,
        params,
    );
}

async function findDormMembershipsForListStaff(connection, params = []) {
    return connection.query(
        'SELECT m.*,' +
            require('./permission-rows').projection('m') +
            ',a.admin_id,a.full_name,a.email,a.phone FROM dorm_memberships m JOIN admins a USING(admin_id) WHERE m.dorm_id=$1 ORDER BY m.created_at DESC',
        params,
    );
}

async function beginTransactionForSaveStaff(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function findAdminsForSaveStaff(connection, params = []) {
    return connection.query('SELECT admin_id, role FROM admins WHERE email = $1', params);
}

async function findDormMembershipsForSaveStaff(connection, params = []) {
    return connection.query('SELECT 1 FROM dorm_memberships WHERE admin_id=$1 AND dorm_id<>$2', params);
}

async function insertAdminsForSaveStaff(connection, params = []) {
    return connection.query(
        `INSERT INTO admins (email, password_hash, full_name, phone, role, is_active)
                         VALUES ($1, $2, $3, $4, 'staff', true) RETURNING admin_id`,
        params,
    );
}

async function insertDormMembershipsForSaveStaff(connection, params = []) {
    const r = await connection.query(
        'INSERT INTO dorm_memberships(dorm_id,admin_id,is_active) VALUES($1,$2,true) ON CONFLICT(admin_id) DO UPDATE SET dorm_id=EXCLUDED.dorm_id,is_active=true RETURNING membership_id',
        params.slice(0, 2),
    );
    const permissions = Object.fromEntries(
        require('../config/permissions').PERMISSIONS.map((k, i) => [k, params[i + 2] === true]),
    );
    await require('./permission-rows').setPermissions(
        connection,
        'dorm_membership_permissions',
        'membership_id',
        r.rows[0].membership_id,
        permissions,
    );
    return r;
}

async function commitTransactionForSaveStaff(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForSaveStaff(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function updateDormMembershipsForDisableStaff(connection, params = []) {
    return connection.query(
        'UPDATE dorm_memberships SET is_active = false WHERE membership_id = $1 AND dorm_id = $2',
        params,
    );
}
module.exports = {
    updateStaffInvitationsForInviteStaff,
    findDormSettingsForInviteStaff,
    insertStaffInvitationsForInviteStaff,
    findDormMembershipsForCreatePasswordReset,
    updatePasswordResetTokensForCreatePasswordReset,
    insertPasswordResetTokensForCreatePasswordReset,
    findDormMembershipsForListStaff,
    beginTransactionForSaveStaff,
    findAdminsForSaveStaff,
    findDormMembershipsForSaveStaff,
    insertAdminsForSaveStaff,
    insertDormMembershipsForSaveStaff,
    commitTransactionForSaveStaff,
    rollbackTransactionForSaveStaff,
    updateDormMembershipsForDisableStaff,
};
