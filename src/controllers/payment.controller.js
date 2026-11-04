'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    reviewPayment: createController(service.reviewPayment),
    listPayments: createController(service.listPayments),
});
