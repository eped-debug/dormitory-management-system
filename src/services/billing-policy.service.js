'use strict';
const model = require('../models/billing-policy.model');
const { date } = require('../utils/date');
const { money } = require('../utils/date');
async function billTotal(pool, bill, at = new Date()) {
    if (['paid', 'pending_verify'].includes(bill.payment_status)) {
        const paid = (await model.findPaymentsForBillTotal(pool, [bill.bill_id])).rows[0];
        if (paid)
            return {
                late_fee_amount: Number(paid.late_fee_amount),
                total_amount: Number(paid.amount),
            };
    }
    const policies = (await model.findBillPenaltyPoliciesForBillTotal(pool, [bill.bill_id])).rows;
    let penalty = 0;
    const p = policies[0];
    if (p && bill.payment_status !== 'paid') {
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Bangkok',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(at);
        const overdue = Math.max(
            0,
            Math.floor((Date.parse(today) - Date.parse(date(bill.due_date))) / 86400000) -
                p.grace_period_days,
        );
        const units =
            p.penalty_type === 'daily'
                ? overdue
                : p.penalty_type === 'weekly'
                  ? Math.ceil(overdue / 7)
                  : Math.ceil(overdue / 30);
        penalty = money(Number(p.accrued_before) + units * Number(p.penalty_rate));
    }
    return {
        late_fee_amount: penalty,
        total_amount: money(Number(bill.base_amount) + penalty),
    };
}
module.exports = { billTotal };
