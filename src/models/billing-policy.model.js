'use strict';
async function findPaymentsForBillTotal(connection, params = []) {
    return connection.query(
        `SELECT amount,late_fee_amount FROM payments WHERE bill_id=$1 AND verify_status IN('pending','verified') ORDER BY submitted_at DESC LIMIT 1`,
        params,
    );
}

async function findBillPenaltyPoliciesForBillTotal(connection, params = []) {
    return connection.query(
        'SELECT * FROM bill_penalty_policies WHERE bill_id=$1 ORDER BY effective_from DESC LIMIT 1',
        params,
    );
}
module.exports = { findPaymentsForBillTotal, findBillPenaltyPoliciesForBillTotal };
