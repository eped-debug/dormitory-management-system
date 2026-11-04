'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post(
        '/api/dormitories/:dormId/announcements',
        authMiddleware,
        controllers.publishPriceAnnouncement,
    );
    router.get('/api/dormitories/:dormId/announcements', authMiddleware, controllers.listPriceAnnouncements);
    router.put('/api/dormitories/:dormId', authMiddleware, controllers.updateDorm);
    router.delete('/api/dormitories/:dormId', authMiddleware, controllers.archiveDorm);
    router.get('/api/dormitories', authMiddleware, controllers.listDorms);
    router.get('/api/dormitories/:id', authMiddleware, controllers.getDorm);
    router.post('/api/dormitories/wizard', authMiddleware, controllers.createDorm);
    return router;
};
