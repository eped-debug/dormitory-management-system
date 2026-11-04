'use strict';
async function insertAuditLogsForAudit(connection, params = []) {
    return connection.query(
        `INSERT INTO audit_logs(dorm_id,actor_type,admin_id,tenant_id,action,target_table,target_id,new_data,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        params,
    );
}
module.exports = { insertAuditLogsForAudit };
