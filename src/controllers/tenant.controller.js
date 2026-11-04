'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    returnRegistrationDocuments: createController(service.returnRegistrationDocuments),
    moveTenant: createController(service.moveTenant),
    updateTenant: createController(service.updateTenant),
    listTenants: createController(service.listTenants),
    listRegistrations: createController(service.listRegistrations),
    approveRegistration: createController(service.approveRegistration),
    checkoutTenant: createController(service.checkoutTenant),
});
