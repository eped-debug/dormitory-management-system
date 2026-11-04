'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/notifications', authMiddleware, controllers.listNotifications);
    router.post(
        '/api/dormitories/:dormId/notifications/:notificationId/retry',
        authMiddleware,
        controllers.retryNotification,
    );
    router.post('/api/line/webhook/:dormId', controllers.handleWebhook);
    return router;
};
