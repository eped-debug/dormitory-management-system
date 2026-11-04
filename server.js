'use strict';
const { createApp } = require('./src/app');
const { PORT } = require('./src/config/env');
const { startScheduler } = require('./src/services/scheduler.service');
const app = createApp();
if (require.main === module) {
    const server = app.listen(PORT, () => console.log('DormDesk: http://localhost:' + PORT));
    const scheduler = startScheduler(app.locals.services.notifications);
    const shutdown = () => {
        scheduler.stop();
        server.close(() => app.locals.pool.end().finally(() => process.exit(0)));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}
module.exports = { app, pgPool: app.locals.pool };
