'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.put('/api/room-types/:id', authMiddleware, controllers.updateRoomType);
    router.get('/api/dormitories/:dormId/room-types', authMiddleware, controllers.listRoomTypes);
    router.post('/api/dormitories/:dormId/room-types', authMiddleware, controllers.createRoomType);
    router.post('/api/room-types/:id/price-history', authMiddleware, controllers.changeRoomTypePrice);
    router.get('/api/room-types/:id/price-history', authMiddleware, controllers.getRoomTypePriceHistory);
    router.delete('/api/room-types/:id', authMiddleware, controllers.disableRoomType);
    return router;
};
