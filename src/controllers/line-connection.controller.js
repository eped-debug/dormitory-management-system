'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) =>
    Object.fromEntries(
        ['getStatus', 'preview', 'save', 'configureWebhook', 'checkWebhook', 'challenge', 'loginProof'].map(
            (key) => [key, createController(service[key])],
        ),
    );
