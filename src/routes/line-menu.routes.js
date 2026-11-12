'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controller) => {
    const router = Router();
    router.post('/api/dormitories/:dormId/rich-menu', authMiddleware, controller.install);
    router.post('/api/dormitories/:dormId/line-menu-link', authMiddleware, controller.createLink);
    router.post('/api/liff/menu-link', controller.completeLink);
    return router;
};
