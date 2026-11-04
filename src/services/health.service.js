'use strict';
module.exports = function createHealthService(ctx) {
    const { reply } = require('../utils/response');
    async function health(context) {
        return reply(
            {
                status: 'ok',
                schema_tables: 32,
            },
            200,
        );
    }
    return { health };
};
