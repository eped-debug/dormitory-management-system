'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    health: createController(service.health),
});
