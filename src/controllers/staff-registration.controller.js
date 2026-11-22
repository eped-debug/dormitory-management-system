'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) =>
    Object.fromEntries(
        ['register', 'status', 'resubmit', 'search', 'review'].map((k) => [k, createController(service[k])]),
    );
