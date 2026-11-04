'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    getPublicDorm: createController(service.getPublicDorm),
    getTenantPortal: createController(service.getTenantPortal),
    registerTenant: createController(service.registerTenant),
    resubmitDocument: createController(service.resubmitDocument),
    cancelRegistration: createController(service.cancelRegistration),
    respondToAppointment: createController(service.respondToAppointment),
    requestIssueCancellation: createController(service.requestIssueCancellation),
    submitMeter: createController(service.submitMeter),
    submitPaymentProof: createController(service.submitPaymentProof),
    submitIssue: createController(service.submitIssue),
});
