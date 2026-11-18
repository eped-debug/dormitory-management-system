'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.put('/api/dormitories/:dormId/meter-permissions', authMiddleware, controllers.setMeterPermissions);
    router.get('/api/dormitories/:dormId/meters', authMiddleware, controllers.listMeters);
    router.post('/api/dormitories/:dormId/meters', authMiddleware, controllers.saveMeterBatch);
    router.post('/api/dormitories/:dormId/meter-photos', authMiddleware, controllers.saveMeterPhoto);
    router.put('/api/meters/:readingId/review', authMiddleware, controllers.reviewMeter);
    return router;
};
