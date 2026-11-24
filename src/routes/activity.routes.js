'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
const { createController } = require('../utils/controller');
module.exports = (service) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/activity', authMiddleware, createController(service.history));
    router.get('/api/dormitories/:dormId/work-counts', authMiddleware, createController(service.badges));
    return router;
};
