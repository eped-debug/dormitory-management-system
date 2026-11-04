'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    createChargeType: createController(service.createChargeType),
    updateCommonRates: createController(service.updateCommonRates),
});
