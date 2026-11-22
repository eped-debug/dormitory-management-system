'use strict';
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
    findPasswordResetTokensForCompletePasswordReset,
    updateAdminsForCompletePasswordReset,
    updatePasswordResetTokensForCompletePasswordReset,
    findAdminsForRegisterOwner,
    insertAdminsForRegisterOwner,
    findAdminsForLogin,
    findAdminsForGetCurrentAdmin,
};
