'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    cancelInvoice: createController(service.cancelInvoice),
    updateInvoiceRemarks: createController(service.updateInvoiceRemarks),
    sendInvoice: createController(service.sendInvoice),
    sendAllInvoices: createController(service.sendAllInvoices),
    createPenaltyPolicy: createController(service.createPenaltyPolicy),
    listPenaltyPolicies: createController(service.listPenaltyPolicies),
    listInvoices: createController(service.listInvoices),
    getInvoice: createController(service.getInvoice),
    generateInvoices: createController(service.generateInvoices),
    saveInvoiceImage: createController(service.saveInvoiceImage),
});
