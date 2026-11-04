'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.put('/api/dormitories/:dormId/policies', authMiddleware, controllers.updatePolicies);
    router.put('/api/dormitories/:dormId/settings', authMiddleware, controllers.updateSettings);
    return router;
};
