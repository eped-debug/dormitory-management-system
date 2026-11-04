'use strict';
const cron = require('node-cron');
function startScheduler(notifications) {
    let running = false;
    return cron.schedule(
        '* * * * *',
        async () => {
            if (running) return;
            running = true;
            try {
                await notifications.tick();
            } catch (error) {
                console.error('Worker:', error.message);
            } finally {
                running = false;
            }
        },
        { timezone: 'Asia/Bangkok' },
    );
}
module.exports = { startScheduler };
