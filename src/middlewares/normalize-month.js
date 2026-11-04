'use strict';
const { asyncMiddleware } = require('./errors');
module.exports = (ctx) => {
    const middleware = (req, res, next) => {
        for (const data of [req.query, req.body])
            if (data?.billing_month) {
                const value = String(data.billing_month);
                if (!/^\d{4}-(0[1-9]|1[0-2])(-01)?$/.test(value))
                    return res.status(400).json({
                        error: 'รอบเดือนต้องเป็น YYYY-MM หรือ YYYY-MM-01',
                    });
                data.billing_month = value.slice(0, 7) + '-01';
            }
        next();
    };
    return asyncMiddleware(middleware);
};
