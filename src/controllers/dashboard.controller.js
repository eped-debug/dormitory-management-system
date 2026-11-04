'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    getDashboard: createController(service.getDashboard),
});
