'use strict';
const { Router } = require('express');

module.exports = (controllers) => {
    const router = Router();
    router.get('/api/health', controllers.health);
    return router;
};
