'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    publishPriceAnnouncement: createController(service.publishPriceAnnouncement),
    listPriceAnnouncements: createController(service.listPriceAnnouncements),
    updateDorm: createController(service.updateDorm),
    archiveDorm: createController(service.archiveDorm),
    listDorms: createController(service.listDorms),
    getDorm: createController(service.getDorm),
    createDorm: createController(service.createDorm),
});
