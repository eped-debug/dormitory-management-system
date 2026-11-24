'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
const { createController } = require('../utils/controller');
module.exports = (service) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/rich-menu', authMiddleware, createController(service.status));
    router.post(
        '/api/dormitories/:dormId/rich-menu/install',
        authMiddleware,
        createController(service.install),
    );
    router.get('/api/dormitories/:dormId/line-menu/me', authMiddleware, createController(service.me));
    router.post('/api/dormitories/:dormId/line-menu/me', authMiddleware, createController(service.challenge));
    router.delete('/api/dormitories/:dormId/line-menu/me', authMiddleware, createController(service.unlink));
    return router;
};
