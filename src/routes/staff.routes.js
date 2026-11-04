'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/dormitories/:dormId/staff/invitations', authMiddleware, controllers.inviteStaff);
    router.post(
        '/api/dormitories/:dormId/staff/:membershipId/reset-password',
        authMiddleware,
        controllers.createPasswordReset,
    );
    router.get('/api/dormitories/:dormId/staff', authMiddleware, controllers.listStaff);
    router.post('/api/dormitories/:dormId/staff', authMiddleware, controllers.saveStaff);
    router.delete('/api/dormitories/:dormId/staff/:membershipId', authMiddleware, controllers.disableStaff);
    return router;
};
