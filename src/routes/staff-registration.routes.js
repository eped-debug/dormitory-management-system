'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controller) => {
    const router = Router();
    router.post('/api/auth/staff/register', controller.register);
    router.get('/api/auth/staff/status', authMiddleware, controller.status);
    router.post('/api/auth/staff/resubmit', authMiddleware, controller.resubmit);
    router.post('/api/dormitories/:dormId/staff/registrations/search', authMiddleware, controller.search);
    router.post(
        '/api/dormitories/:dormId/staff/registrations/:registrationId/review',
        authMiddleware,
        controller.review,
    );
    return router;
};
