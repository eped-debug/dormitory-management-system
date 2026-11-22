'use strict';
async function findPaymentsForBillTotal(connection, params = []) {
    return connection.query(
        `SELECT amount,late_fee_amount FROM payments WHERE bill_id=$1 AND verify_status IN('pending','verified') ORDER BY submitted_at DESC LIMIT 1`,
        params,
    );
}

async function findBillPenaltyPoliciesForBillTotal(connection, params = []) {
    return connection.query(
        `SELECT new_data->>'penalty_type' AS penalty_type,(new_data->>'penalty_rate')::numeric AS penalty_rate,COALESCE((new_data->>'grace_period_days')::int,0) AS grace_period_days,COALESCE((new_data->>'accrued_before')::numeric,0) AS accrued_before FROM audit_logs WHERE target_table='bills' AND target_id=$1 AND action='billing.penalty_snapshot' ORDER BY (new_data->>'effective_from')::date DESC,audit_log_id DESC LIMIT 1`,
        params,
    );
}
module.exports = { findPaymentsForBillTotal, findBillPenaltyPoliciesForBillTotal };
