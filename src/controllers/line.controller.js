'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    listNotifications: createController(service.listNotifications),
    retryNotification: createController(service.retryNotification),
    handleWebhook: createController(service.handleWebhook),
});
