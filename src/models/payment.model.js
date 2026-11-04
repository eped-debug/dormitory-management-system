'use strict';
async function findPaymentsForReviewPayment(connection, params = []) {
    return connection.query(
        'SELECT p.*,s.tenant_id FROM payments p JOIN bills b USING(bill_id) JOIN tenancies s USING(tenancy_id) WHERE payment_id=$1 FOR UPDATE OF p',
        params,
    );
}

async function updatePaymentsForReviewPayment(connection, params = []) {
    return connection.query(
        'UPDATE payments SET verify_status=$1,verified_by_admin_id=$2,verified_at=now(),review_note=$3 WHERE payment_id=$4',
        params,
    );
}

async function updateBillsForReviewPayment(connection, params = []) {
    return connection.query('UPDATE bills SET payment_status=$1 WHERE bill_id=$2', params);
}

async function insertLineNotificationsForReviewPayment(connection, params = []) {
    return connection.query(
        `INSERT INTO line_notifications(tenant_id,bill_id,payment_id,payment_result,notification_type,dedupe_key,message_payload) VALUES($1,$2,$3,$4,'payment',$5,$6)`,
        params,
    );
}

async function findPaymentsForListPayments(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    p.payment_id, p.bill_id, p.method, p.amount, p.late_fee_amount,
                    p.paid_at, p.payment_proof_url, p.verify_status, p.review_note, p.submitted_at,
                    r.room_number, r.floor,
                    t.full_name as tenant_name, t.phone as tenant_phone,
                    b.billing_month, b.base_amount
                FROM payments p
                JOIN bills b ON p.bill_id = b.bill_id
                JOIN tenancies sty ON b.tenancy_id = sty.tenancy_id
                JOIN rooms r ON sty.room_id = r.room_id
                JOIN tenants t ON sty.tenant_id = t.tenant_id
                WHERE r.dorm_id = $1 AND ($2::date IS NULL OR b.billing_month=$2::date)
                ORDER BY p.submitted_at DESC
            `,
        params,
    );
}
module.exports = {
    findPaymentsForReviewPayment,
    updatePaymentsForReviewPayment,
    updateBillsForReviewPayment,
    insertLineNotificationsForReviewPayment,
    findPaymentsForListPayments,
};
