'use strict';
const model = require('../models/audit.model');
async function audit(db, context, action, table, id, data, reason) {
    await model.insertAuditLogsForAudit(db, [
        context.dormId || context.lineDormId,
        context.system ? 'system' : context.lineUserId ? 'tenant' : 'admin',
        context.system || context.lineUserId ? null : context.actor.admin_id,
        context.auditTenantId || null,
        action,
        table,
        id,
        JSON.stringify(data || {}),
        reason || null,
    ]);
}
module.exports = { audit };
