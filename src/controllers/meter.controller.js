'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    setMeterPermissions: createController(service.setMeterPermissions),
    listMeters: createController(service.listMeters),
    saveMeterBatch: createController(service.saveMeterBatch),
    saveMeterPhoto: createController(service.saveMeterPhoto),
    reviewMeter: createController(service.reviewMeter),
});
