'use strict';
async function findLineNotificationsForListNotifications(connection, params = []) {
    return connection.query(
        'SELECT n.* FROM line_notifications n JOIN tenants t USING(tenant_id) WHERE t.dorm_id=$1 ORDER BY n.created_at DESC LIMIT 100',
        params,
    );
}

async function findLineNotificationsForRetryNotification(connection, params = []) {
    return connection.query(
        `SELECT n.* FROM line_notifications n JOIN tenants t USING(tenant_id) WHERE n.notification_id=$1 AND t.dorm_id=$2 AND n.status='failed'`,
        params,
    );
}

async function updateLineNotificationsForRetryNotification(connection, params = []) {
    return connection.query(
        `UPDATE line_notifications SET message_payload=message_payload || $1::jsonb WHERE notification_id=$2`,
        params,
    );
}

async function findLineOaChannelsForHandleWebhook(connection, params = []) {
    return connection.query('SELECT * FROM line_oa_channels WHERE dorm_id=$1 AND is_active', params);
}

async function updateTenantsForHandleWebhook(connection, params = []) {
    return connection.query(
        'UPDATE tenants SET line_oa_user_id=$1,oa_linked_at=now() WHERE dorm_id=$2 AND line_liff_user_id=$1',
        params,
    );
}
module.exports = {
    findLineNotificationsForListNotifications,
    findLineNotificationsForRetryNotification,
    updateLineNotificationsForRetryNotification,
    findLineOaChannelsForHandleWebhook,
    updateTenantsForHandleWebhook,
};
