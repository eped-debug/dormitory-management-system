'use strict';
const { PERMISSIONS } = require('../config/permissions');
function projection(alias = 'm') {
    return PERMISSIONS.map(
        (code) =>
            `EXISTS(SELECT 1 FROM dorm_membership_permissions mp JOIN permissions p USING(permission_id) WHERE mp.membership_id=${alias}.membership_id AND p.permission_code='${code}' AND p.is_active) AS ${code}`,
    ).join(',');
}
async function setPermissions(db, table, key, id, permissions) {
    const allowed = {
        dorm_membership_permissions: 'membership_id',
        staff_invitation_permissions: 'invitation_id',
    };
    if (allowed[table] !== key) throw Error('Invalid permission target');
    await db.query('DELETE FROM ' + table + ' WHERE ' + key + '=$1', [id]);
    const codes = PERMISSIONS.filter((k) => permissions[k] === true);
    await db.query(
        'INSERT INTO ' +
            table +
            '(' +
            key +
            ',permission_id) SELECT $1,permission_id FROM permissions WHERE permission_code=ANY($2::text[]) AND is_active',
        [id, codes],
    );
}
module.exports = { projection, setPermissions };
