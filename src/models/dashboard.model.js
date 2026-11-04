'use strict';
async function findRoomsForGetDashboard(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    COUNT(room_id) as total,
                    COUNT(CASE WHEN status = 'occupied' THEN 1 END) as occupied,
                    COUNT(CASE WHEN status = 'vacant' THEN 1 END) as vacant
                FROM rooms WHERE dorm_id = $1
            `,
        params,
    );
}

async function findPaymentsForGetDashboard(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    payment_status,
                    COUNT(bill_id) as count,
                    COALESCE(SUM(CASE WHEN b.payment_status='paid' THEN COALESCE((SELECT amount FROM payments p WHERE p.bill_id=b.bill_id AND p.verify_status='verified' LIMIT 1), b.base_amount) ELSE b.base_amount END), 0) as amount
                FROM bills b
                JOIN tenancies sty ON b.tenancy_id = sty.tenancy_id
                JOIN rooms r ON sty.room_id = r.room_id
                WHERE r.dorm_id = $1 AND b.billing_month = $2 AND b.document_status <> 'cancelled'
                GROUP BY payment_status
            `,
        params,
    );
}

async function findIssuesForGetDashboard(connection, params = []) {
    return connection.query(
        `
                SELECT i.status, COUNT(issue_id) as count
                FROM issues i
                JOIN rooms r ON i.room_id = r.room_id
                WHERE r.dorm_id = $1
                GROUP BY i.status
            `,
        params,
    );
}

async function findMeterReadingsForGetDashboard(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    TO_CHAR(mr.billing_month, 'YYYY-MM') as month,
                    mr.utility_type,
                    COALESCE(SUM(mr.consumption_units), 0) as total_units
                FROM meter_readings mr
                JOIN rooms r ON mr.room_id = r.room_id
                WHERE r.dorm_id = $1 AND mr.status = 'confirmed'
                GROUP BY month, mr.utility_type
                ORDER BY month ASC
            `,
        params,
    );
}
module.exports = {
    findRoomsForGetDashboard,
    findPaymentsForGetDashboard,
    findIssuesForGetDashboard,
    findMeterReadingsForGetDashboard,
};
