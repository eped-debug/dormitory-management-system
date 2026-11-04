'use strict';
module.exports = function createDashboardService(ctx) {
    const model = require('../models/dashboard.model');
    const { pool } = ctx;
    const { reply } = require('../utils/response');
    async function getDashboard(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const { billing_month } = context.query;
            const bMonth = billing_month || require('../utils/date').month() + '-01';
            let stats = {
                total_rooms: 0,
                occupied_rooms: 0,
                vacant_rooms: 0,
                occupancy_rate: 0,
                revenue_this_month: 0,
                payment_status_counts: {
                    paid: 0,
                    pending: 0,
                    unpaid: 0,
                },
                payment_amounts: {
                    paid: 0,
                    pending: 0,
                    unpaid: 0,
                },
                repair_counts: {
                    pending: 0,
                    in_progress: 0,
                    done: 0,
                    cancelled: 0,
                },
                utility_history: [],
            };
            {
                const rRes = await model.findRoomsForGetDashboard(pool, [dormId]);
                stats.total_rooms = parseInt(rRes.rows[0].total || 0);
                stats.occupied_rooms = parseInt(rRes.rows[0].occupied || 0);
                stats.vacant_rooms = parseInt(rRes.rows[0].vacant || 0);
                stats.occupancy_rate =
                    stats.total_rooms > 0 ? Math.round((stats.occupied_rooms / stats.total_rooms) * 100) : 0;
                const bRes = await model.findPaymentsForGetDashboard(pool, [dormId, bMonth]);
                bRes.rows.forEach((row) => {
                    const st = row.payment_status;
                    const cnt = parseInt(row.count || 0);
                    const amt = parseFloat(row.amount || 0);
                    if (st === 'paid') {
                        stats.payment_status_counts.paid += cnt;
                        stats.payment_amounts.paid += amt;
                        stats.revenue_this_month += amt;
                    } else if (st === 'pending_verify') {
                        stats.payment_status_counts.pending += cnt;
                        stats.payment_amounts.pending += amt;
                    } else {
                        stats.payment_status_counts.unpaid += cnt;
                        stats.payment_amounts.unpaid += amt;
                    }
                });
                const iRes = await model.findIssuesForGetDashboard(pool, [dormId]);
                iRes.rows.forEach((row) => {
                    if (stats.repair_counts[row.status] !== undefined) {
                        stats.repair_counts[row.status] = parseInt(row.count || 0);
                    }
                });
                const uRes = await model.findMeterReadingsForGetDashboard(pool, [dormId]);
                const monthMap = {};
                uRes.rows.forEach((r) => {
                    if (!monthMap[r.month])
                        monthMap[r.month] = {
                            month: r.month,
                            electric_units: 0,
                            water_units: 0,
                        };
                    if (r.utility_type === 'electric')
                        monthMap[r.month].electric_units = parseFloat(r.total_units);
                    if (r.utility_type === 'water') monthMap[r.month].water_units = parseFloat(r.total_units);
                });
                stats.utility_history = Object.values(monthMap);
                stats.repair_equipment = (
                    await pool.query(
                        "SELECT COALESCE(equipment_category_snapshot,'รายการเดิม') AS category,COALESCE(equipment_name_snapshot,'ไม่ระบุอุปกรณ์') AS equipment,count(*)::int AS count FROM issues i JOIN rooms r USING(room_id) WHERE r.dorm_id=$1 GROUP BY 1,2 ORDER BY count DESC",
                        [dormId],
                    )
                ).rows;
            }
            return reply(
                {
                    dashboard: stats,
                },
                200,
            );
        } catch (err) {
            console.error('Dashboard stats error:', err);
            return reply(
                {
                    error: 'เกิดข้อผิดพลาดในการคำนวณแดชบอร์ด',
                },
                500,
            );
        }
    }
    return { getDashboard };
};
