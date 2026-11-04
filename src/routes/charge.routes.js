'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/dormitories/:dormId/charge-types', authMiddleware, controllers.createChargeType);
    router.put('/api/dormitories/:dormId/common-rates', authMiddleware, controllers.updateCommonRates);
    return router;
};
