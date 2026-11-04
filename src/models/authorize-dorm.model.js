'use strict';
async function findAdminsForAuthorizedorm(connection, params = []) {
    return connection.query('SELECT * FROM admins WHERE admin_id=$1 AND is_active', params);
}

async function findDormsForAuthorizedorm(connection, params = []) {
    return connection.query('SELECT * FROM dorms WHERE dorm_id=$1 AND is_active', params);
}

async function findDormMembershipsForAuthorizedorm(connection, params = []) {
    return connection.query(
        'SELECT m.*,' +
            require('./permission-rows').projection('m') +
            ' FROM dorm_memberships m WHERE dorm_id=$1 AND admin_id=$2 AND is_active',
        params,
    );
}

async function findMeterReadingsForAuthorizedorm(connection, params = []) {
    return connection.query('SELECT utility_type FROM meter_readings WHERE reading_id=$1', params);
}

async function resolveDorm(connection, key, params) {
    const queries = require('./dorm-resolution');
    return connection.query(queries[key], params);
}
module.exports = {
    findAdminsForAuthorizedorm,
    findDormsForAuthorizedorm,
    findDormMembershipsForAuthorizedorm,
    findMeterReadingsForAuthorizedorm,
    resolveDorm,
};
