'use strict';
module.exports = (pool) => {
    const ctx = { pool };
    ctx.activity = require('./activity.service')(ctx);
    ctx.richMenus = require('./rich-menu.service')(ctx);
    ctx.invoiceImages = require('./invoice-image.service')();
    ctx.notifications = require('./notification.service')(ctx);
    ctx.lineConnection = require('./line-connection.service')(ctx);
    ctx.repair = require('./repair.service')(ctx);
    ctx.registrationNotifications = require('./registration-notification.service')(ctx);
    return {
        richMenus: ctx.richMenus,
        activity: ctx.activity,
        staffRegistration: require('./staff-registration.service')(ctx),
        registrationNotifications: ctx.registrationNotifications,
        notifications: ctx.notifications,
        lineConnection: ctx.lineConnection,
        health: require('./health.service')(ctx),
        liff: require('./liff.service')(ctx),
        tenant: require('./tenant.service')(ctx),
        settings: require('./settings.service')(ctx),
        line: require('./line.service')(ctx),
        billing: require('./billing.service')(ctx),
        payment: require('./payment.service')(ctx),
        staff: require('./staff.service')(ctx),
        auth: require('./auth.service')(ctx),
        dorm: require('./dorm.service')(ctx),
        repair: ctx.repair,
        meter: require('./meter.service')(ctx),
        'room-type': require('./room-type.service')(ctx),
        charge: require('./charge.service')(ctx),
        document: require('./document.service')(ctx),
        room: require('./room.service')(ctx),
        dashboard: require('./dashboard.service')(ctx),
    };
};
