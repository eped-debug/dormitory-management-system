'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    acceptStaffInvitation: createController(service.acceptStaffInvitation),
    completePasswordReset: createController(service.completePasswordReset),
    registerOwner: createController(service.registerOwner),
    login: createController(service.login),
    getCurrentAdmin: createController(service.getCurrentAdmin),
});
