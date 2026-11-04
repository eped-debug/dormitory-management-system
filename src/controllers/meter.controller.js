'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    setMeterPermissions: createController(service.setMeterPermissions),
    listMeters: createController(service.listMeters),
    saveMeterBatch: createController(service.saveMeterBatch),
    reviewMeter: createController(service.reviewMeter),
});
