'use strict';
// Connection metadata is versioned in the existing audit table; secrets stay in line_oa_channels.
async function get(db, id) {
    const channel = (await db.query('SELECT * FROM line_oa_channels WHERE dorm_id=$1', [id])).rows[0];
    if (!channel) return null;
    const data = (
        await db.query(
            "SELECT new_data FROM audit_logs WHERE dorm_id=$1 AND action='line.connection.save' ORDER BY audit_log_id DESC LIMIT 1",
            [id],
        )
    ).rows[0]?.new_data;
    const config = data?.channel_id === channel.channel_id ? data : null;
    return { ...channel, config };
}
async function event(db, id, action) {
    return (
        (
            await db.query(
                'SELECT new_data FROM audit_logs WHERE dorm_id=$1 AND action=$2 ORDER BY audit_log_id DESC LIMIT 1',
                [id, action],
            )
        ).rows[0]?.new_data || null
    );
}
async function save(db, id, provider, channel, secret) {
    return db.query(
        "INSERT INTO line_oa_channels(dorm_id,provider_id,channel_id,channel_secret_encrypted,access_token_encrypted,is_active) VALUES($1,$2,$3,$4,'managed',true) ON CONFLICT(dorm_id) DO UPDATE SET provider_id=$2,channel_id=$3,channel_secret_encrypted=$4,access_token_encrypted='managed',is_active=true,updated_at=now()",
        [id, provider, channel, secret],
    );
}
async function lock(db, id) {
    return db.query('SELECT dorm_id FROM dorms ORDER BY dorm_id LIMIT 1 FOR UPDATE', []);
}
async function hasUsers(db, id) {
    return (
        (
            await db.query(
                "SELECT 1 FROM tenants WHERE dorm_id=$1 UNION ALL SELECT 1 FROM tenant_registrations WHERE dorm_id=$1 AND status='pending' LIMIT 1",
                [id],
            )
        ).rowCount > 0
    );
}
async function usedElsewhere(db, id, channel, login, liff) {
    return (
        (
            await db.query(
                "SELECT 1 FROM line_oa_channels c WHERE c.dorm_id<>$1 AND (c.channel_id=$2 OR EXISTS(SELECT 1 FROM audit_logs a WHERE a.dorm_id=c.dorm_id AND a.action='line.connection.save' AND a.audit_log_id=(SELECT max(b.audit_log_id) FROM audit_logs b WHERE b.dorm_id=c.dorm_id AND b.action='line.connection.save') AND (a.new_data->>'login_channel_id'=$3 OR a.new_data->>'liff_id'=$4)))",
                [id, channel, login, liff],
            )
        ).rowCount > 0
    );
}
async function ready(db, id, connection, origin) {
    if (!connection?.is_active || !connection.config) return false;
    if (origin && connection.config.endpoint !== origin + '/liff-app.html?dorm_id=' + id) return false;
    const webhook = await event(db, id, 'line.connection.webhook');
    const pair = await event(db, id, 'line.connection.paired');
    return (
        (!origin || webhook?.endpoint === origin + '/api/line/webhook/' + id) &&
        webhook?.revision === connection.config.revision &&
        webhook.active === true &&
        webhook.success === true &&
        pair?.revision === connection.config.revision
    );
}
module.exports = { get, event, save, lock, hasUsers, usedElsewhere, ready };
