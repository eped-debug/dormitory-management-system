'use strict';
async function findStaffInvitationsForAcceptStaffInvitation(connection, params = []) {
    return connection.query(
        "SELECT i.*,COALESCE((SELECT jsonb_object_agg(p.permission_code,true) FROM staff_invitation_permissions ip JOIN permissions p USING(permission_id) WHERE ip.invitation_id=i.invitation_id AND p.is_active),'{}'::jsonb) AS permissions FROM staff_invitations i WHERE token_hash=$1 AND status='pending' AND expires_at>now() FOR UPDATE OF i",
        params,
    );
}

async function findAdminsForAcceptStaffInvitation(connection, params = []) {
    return connection.query('SELECT 1 FROM admins WHERE email=$1', params);
}

async function insertAdminsForAcceptStaffInvitation(connection, params = []) {
    return connection.query(
        `INSERT INTO admins(email,password_hash,role,full_name,phone) VALUES($1,$2,'staff',$3,$4) RETURNING admin_id`,
        params,
    );
}

async function insertDormMembershipsForAcceptStaffInvitation(connection, params = [], fragments = []) {
    const r = await connection.query(
        'INSERT INTO dorm_memberships(dorm_id,admin_id) VALUES($1,$2) RETURNING membership_id',
        params,
    );
    const permissions = Object.fromEntries(
        (fragments[0] || '')
            .split(',')
            .filter(Boolean)
            .map((k) => [k, true]),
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

async function updateStaffInvitationsForAcceptStaffInvitation(connection, params = []) {
    return connection.query(
        `UPDATE staff_invitations SET status='accepted',accepted_at=now() WHERE invitation_id=$1`,
        params,
    );
}

async function findPasswordResetTokensForCompletePasswordReset(connection, params = []) {
    return connection.query(
        'SELECT * FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE',
        params,
    );
}

async function updateAdminsForCompletePasswordReset(connection, params = []) {
    return connection.query('UPDATE admins SET password_hash=$1 WHERE admin_id=$2', params);
}

async function updatePasswordResetTokensForCompletePasswordReset(connection, params = []) {
    return connection.query('UPDATE password_reset_tokens SET used_at=now() WHERE reset_token_id=$1', params);
}

async function findAdminsForRegisterOwner(connection, params = []) {
    return connection.query('SELECT admin_id FROM admins WHERE email = $1', params);
}

async function insertAdminsForRegisterOwner(connection, params = []) {
    return connection.query(
        `INSERT INTO admins (full_name, email, phone, password_hash, role, is_active) 
                 VALUES ($1, $2, $3, $4, 'owner', true) 
                 RETURNING admin_id, full_name, email, phone`,
        params,
    );
}

async function findAdminsForLogin(connection, params = []) {
    return connection.query('SELECT * FROM admins WHERE email = $1 AND is_active = true', params);
}

async function findAdminsForGetCurrentAdmin(connection, params = []) {
    return connection.query(
        'SELECT admin_id, full_name, email, phone, role, is_active FROM admins WHERE admin_id = $1',
        params,
    );
}
module.exports = {
    findStaffInvitationsForAcceptStaffInvitation,
    findAdminsForAcceptStaffInvitation,
    insertAdminsForAcceptStaffInvitation,
    insertDormMembershipsForAcceptStaffInvitation,
    updateStaffInvitationsForAcceptStaffInvitation,
    findPasswordResetTokensForCompletePasswordReset,
    updateAdminsForCompletePasswordReset,
    updatePasswordResetTokensForCompletePasswordReset,
    findAdminsForRegisterOwner,
    insertAdminsForRegisterOwner,
    findAdminsForLogin,
    findAdminsForGetCurrentAdmin,
};
