'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    updatePolicies: createController(service.updatePolicies),
    updateSettings: createController(service.updateSettings),
});
