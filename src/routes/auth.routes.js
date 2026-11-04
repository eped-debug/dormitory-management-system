'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/auth/invitations/accept', controllers.acceptStaffInvitation);
    router.post('/api/auth/password-reset/complete', controllers.completePasswordReset);
    router.post('/api/auth/register', controllers.registerOwner);
    router.post('/api/auth/login', controllers.login);
    router.get('/api/auth/me', authMiddleware, controllers.getCurrentAdmin);
    return router;
};
