'use strict';
async function get(db, id) {
    const r = await db.query(
        "SELECT action,new_data FROM audit_logs WHERE target_table='bills' AND target_id=$1 AND action IN('invoice.remarks','invoice.image') ORDER BY audit_log_id DESC",
        [id],
    );
    return {
        remarks: r.rows.find((x) => x.action === 'invoice.remarks')?.new_data?.remarks || '',
        invoice_image_url: r.rows.find((x) => x.action === 'invoice.image')?.new_data?.image_url || null,
    };
}
async function lockBill(db, id) {
    return (await db.query('SELECT payment_status FROM bills WHERE bill_id=$1 FOR UPDATE', [id])).rows[0];
}
async function clearQueuedImage(db, id) {
    return db.query(
        "UPDATE line_notifications SET message_payload=message_payload || '{\"image_url\":null}'::jsonb WHERE bill_id=$1 AND notification_type='invoice' AND status='pending'",
        [id],
    );
}
module.exports = { get, lockBill, clearQueuedImage };
