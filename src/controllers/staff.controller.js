'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    inviteStaff: createController(service.inviteStaff),
    createPasswordReset: createController(service.createPasswordReset),
    listStaff: createController(service.listStaff),
    saveStaff: createController(service.saveStaff),
    disableStaff: createController(service.disableStaff),
});
