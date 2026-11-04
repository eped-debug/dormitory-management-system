'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/payments/:id/verify', authMiddleware, controllers.reviewPayment);
    router.get('/api/dormitories/:dormId/payments', authMiddleware, controllers.listPayments);
    return router;
};
