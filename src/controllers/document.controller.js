'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    createDocumentRequirement: createController(service.createDocumentRequirement),
    disableDocumentRequirement: createController(service.disableDocumentRequirement),
});
