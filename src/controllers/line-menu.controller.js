'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    install: createController(service.install),
    createLink: createController(service.createLink),
    completeLink: createController(service.completeLink),
});
