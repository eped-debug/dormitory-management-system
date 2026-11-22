'use strict';
async function findBillsForSendAllInvoices(connection, params = []) {
    return connection.query(
        `SELECT b.bill_id FROM bills b JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) WHERE r.dorm_id=$1 AND b.billing_month=$2 AND b.document_status='issued' AND b.payment_status<>'paid'`,
        params,
    );
}

async function insertDormPenaltyPoliciesForCreatePenaltyPolicy(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_penalty_policies(dorm_id,penalty_type,penalty_rate,effective_from,created_by_admin_id,reason) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
        params,
    );
}

async function findDormPenaltyPoliciesForListPenaltyPolicies(connection, params = []) {
    return connection.query(
        'SELECT * FROM dorm_penalty_policies WHERE dorm_id=$1 ORDER BY effective_from DESC',
        params,
    );
}

async function findBillsForListInvoices(connection, params = [], fragments = []) {
    return connection.query(
        `
                SELECT 
                    b.bill_id, b.billing_month, b.due_date, b.base_amount,
                    b.document_status, b.payment_status, b.issued_at,
                    (SELECT reason FROM audit_logs WHERE target_table='bills' AND target_id=b.bill_id AND action='invoice.disputed' AND dorm_id=r.dorm_id ORDER BY audit_log_id DESC LIMIT 1) AS dispute_reason,
                    r.room_number, r.floor,
                    t.tenant_id, t.full_name as tenant_name, t.phone as tenant_phone,
                    d.name as dorm_name, d.promptpay_id,
                    p.payment_id, p.payment_proof_url, p.verify_status
                FROM bills b
                JOIN tenancies sty ON b.tenancy_id = sty.tenancy_id
                JOIN rooms r ON sty.room_id = r.room_id
                JOIN dorms d ON r.dorm_id = d.dorm_id
                JOIN tenants t ON sty.tenant_id = t.tenant_id
                LEFT JOIN payments p ON b.bill_id = p.bill_id AND p.verify_status IN ('pending', 'verified')
                WHERE ${fragments[0]} AND b.document_status <> 'cancelled'
                ORDER BY r.floor ASC, r.room_number ASC
            `,
        params,
    );
}

async function findBillsForGetInvoice(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    b.*,
                    r.room_number, r.floor,
                    t.full_name as tenant_name, t.phone as tenant_phone,
                    d.name as dorm_name, d.address as dorm_address, d.phone as dorm_phone, d.promptpay_id,
                    rt.type_name as room_type_name
                FROM bills b
                JOIN tenancies sty ON b.tenancy_id = sty.tenancy_id
                JOIN rooms r ON sty.room_id = r.room_id
                JOIN dorms d ON r.dorm_id = d.dorm_id
                JOIN tenants t ON sty.tenant_id = t.tenant_id
                LEFT JOIN room_types rt ON r.room_type_id = rt.room_type_id
                WHERE b.bill_id = $1
            `,
        params,
    );
}

async function findBillItemsForGetInvoice(connection, params = []) {
    return connection.query(
        `
                SELECT bi.*, round(bi.quantity*bi.unit_price,2) AS amount, mr.previous_value, mr.current_value, mr.consumption_units
                FROM bill_items bi
                LEFT JOIN meter_readings mr ON bi.reading_id = mr.reading_id
                WHERE bi.bill_id = $1
            `,
        params,
    );
}

async function beginTransactionForGenerateInvoices(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function findTenanciesForGenerateInvoices(connection, params = []) {
    return connection.query(
        `
                    SELECT 
                        sty.tenancy_id, sty.room_id, sty.tenant_id,
                        r.room_number, (SELECT default_water_billing FROM dorm_settings WHERE dorm_id=r.dorm_id) AS water_billing_type
                    FROM tenancies sty
                    JOIN rooms r ON sty.room_id = r.room_id
                    WHERE r.dorm_id = $1 AND sty.ended_at IS NULL ORDER BY r.room_id FOR UPDATE OF r
                `,
        params,
    );
}

async function findDormChargeTypesForGenerateInvoices(connection, params = []) {
    return connection.query(
        `
                    SELECT dct.charge_type_id, dct.charge_code, dct.charge_name, dct.calculation_method, dcp.amount
                    FROM dorm_charge_types dct
                    LEFT JOIN LATERAL (
                        SELECT amount FROM dorm_charge_prices
                        WHERE charge_type_id = dct.charge_type_id AND effective_from <= $2
                        ORDER BY effective_from DESC LIMIT 1
                    ) dcp ON true
                    WHERE dct.dorm_id = $1 AND dct.is_active = true
                `,
        params,
    );
}

async function findBillsForGenerateInvoices(connection, params = []) {
    return connection.query(
        'SELECT bill_id FROM bills WHERE tenancy_id = $1 AND billing_month = $2 AND document_status <> $3',
        params,
    );
}

async function findTenancyRentPricesForGenerateInvoices(connection, params = []) {
    return connection.query(
        'SELECT p.price AS rent_amount FROM tenancies s JOIN rooms r USING(room_id) JOIN LATERAL(SELECT price FROM room_type_prices WHERE room_type_id=r.room_type_id AND effective_from<=s.started_at ORDER BY effective_from DESC LIMIT 1)p ON true WHERE s.tenancy_id=$1',
        [params[0]],
    );
}

async function findMeterReadingsForGenerateInvoices(connection, params = []) {
    return connection.query(
        `
                        SELECT reading_id, consumption_units FROM meter_readings
                        WHERE room_id = $1 AND utility_type = 'electric' AND billing_month = $2 AND status = 'confirmed'
                    `,
        params,
    );
}

async function findMeterReadingsForGenerateInvoices2(connection, params = []) {
    return connection.query(
        `
                            SELECT reading_id, consumption_units FROM meter_readings
                            WHERE room_id = $1 AND utility_type = 'water' AND billing_month = $2 AND status = 'confirmed'
                        `,
        params,
    );
}

async function insertBillsForGenerateInvoices(connection, params = []) {
    return connection.query(
        `
                        INSERT INTO bills (tenancy_id, billing_month, due_date, base_amount, document_status, payment_status, issued_at)
                        VALUES ($1, $2, $3, $4, 'issued', 'unpaid', CURRENT_TIMESTAMP)
                        RETURNING bill_id
                    `,
        params,
    );
}

async function insertBillPenaltyPoliciesForGenerateInvoices(connection, params = []) {
    return connection.query(
        `INSERT INTO audit_logs(dorm_id,actor_type,admin_id,action,target_table,target_id,new_data) SELECT $4,'admin',$3,'billing.penalty_snapshot','bills',$1,jsonb_build_object('source_policy_id',penalty_policy_id,'penalty_type',penalty_type,'penalty_rate',penalty_rate,'grace_period_days',0,'effective_from',$2::text,'accrued_before',0,'reason',reason) FROM dorm_penalty_policies WHERE dorm_id=$4 AND effective_from<=$2::date ORDER BY effective_from DESC LIMIT 1`,
        params,
    );
}

async function insertBillItemsForGenerateInvoices(connection, params = []) {
    return connection.query(
        `INSERT INTO bill_items(bill_id,charge_type_id,item_name,quantity,unit_price) VALUES($1,$2,$3,1,$4)`,
        params,
    );
}

async function insertBillItemsForGenerateInvoices2(connection, params = []) {
    return connection.query(
        `
                        INSERT INTO bill_items (bill_id, item_name, quantity, unit_price)
                        VALUES ($1, 'ค่าเช่าห้องพัก', 1, $2)
                    `,
        params,
    );
}

async function insertBillItemsForGenerateInvoices3(connection, params = []) {
    return connection.query(
        `
                        INSERT INTO bill_items (bill_id, charge_type_id, reading_id, item_name, quantity, unit_price)
                        VALUES ($1, $2, $3, 'ค่ากระแสไฟฟ้า', $4, $5)
                    `,
        params,
    );
}

async function insertBillItemsForGenerateInvoices4(connection, params = []) {
    return connection.query(
        `
                        INSERT INTO bill_items (bill_id, charge_type_id, reading_id, item_name, quantity, unit_price)
                        VALUES ($1, $2, $3, $4, $5, $6)
                    `,
        params,
    );
}

async function insertBillItemsForGenerateInvoices5(connection, params = []) {
    return connection.query(
        `
                            INSERT INTO bill_items (bill_id, charge_type_id, item_name, quantity, unit_price)
                            VALUES ($1, $2, 'ค่าบริการส่วนกลาง', 1, $3)
                        `,
        params,
    );
}

async function commitTransactionForGenerateInvoices(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForGenerateInvoices(connection, params = []) {
    return connection.query('ROLLBACK', params);
}
module.exports = {
    findBillsForSendAllInvoices,
    insertDormPenaltyPoliciesForCreatePenaltyPolicy,
    findDormPenaltyPoliciesForListPenaltyPolicies,
    findBillsForListInvoices,
    findBillsForGetInvoice,
    findBillItemsForGetInvoice,
    beginTransactionForGenerateInvoices,
    findTenanciesForGenerateInvoices,
    findDormChargeTypesForGenerateInvoices,
    findBillsForGenerateInvoices,
    findTenancyRentPricesForGenerateInvoices,
    findMeterReadingsForGenerateInvoices,
    findMeterReadingsForGenerateInvoices2,
    insertBillsForGenerateInvoices,
    insertBillPenaltyPoliciesForGenerateInvoices,
    insertBillItemsForGenerateInvoices,
    insertBillItemsForGenerateInvoices2,
    insertBillItemsForGenerateInvoices3,
    insertBillItemsForGenerateInvoices4,
    insertBillItemsForGenerateInvoices5,
    commitTransactionForGenerateInvoices,
    rollbackTransactionForGenerateInvoices,
};
