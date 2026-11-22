'use strict';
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

async function updateDormMembershipsForDisableStaff(connection, params = []) {
    return connection.query(
        'UPDATE dorm_memberships SET is_active = false WHERE membership_id = $1 AND dorm_id = $2',
        params,
    );
}
module.exports = {
    findDormMembershipsForCreatePasswordReset,
    updatePasswordResetTokensForCreatePasswordReset,
    insertPasswordResetTokensForCreatePasswordReset,
    findDormMembershipsForListStaff,
    updateDormMembershipsForDisableStaff,
};
