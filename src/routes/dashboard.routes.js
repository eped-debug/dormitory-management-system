'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/dashboard', authMiddleware, controllers.getDashboard);
    return router;
};
