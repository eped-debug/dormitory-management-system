'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/line-connection', authMiddleware, controllers.getStatus);
    router.post('/api/dormitories/:dormId/line-connection/preview', authMiddleware, controllers.preview);
    router.put('/api/dormitories/:dormId/line-connection', authMiddleware, controllers.save);
    router.post(
        '/api/dormitories/:dormId/line-connection/webhook',
        authMiddleware,
        controllers.configureWebhook,
    );
    router.post(
        '/api/dormitories/:dormId/line-connection/webhook-check',
        authMiddleware,
        controllers.checkWebhook,
    );
    router.post('/api/dormitories/:dormId/line-connection/challenge', authMiddleware, controllers.challenge);
    router.post('/api/liff/connection-proof', controllers.loginProof);
    return router;
};
