'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/rooms', authMiddleware, controllers.listRooms);
    router.post('/api/dormitories/:dormId/rooms/single', authMiddleware, controllers.createRoom);
    router.post('/api/dormitories/:dormId/rooms/batch', authMiddleware, controllers.createRoomBatch);
    router.put('/api/rooms/:id', authMiddleware, controllers.updateRoom);
    router.delete('/api/rooms/:id', authMiddleware, controllers.removeRoom);
    return router;
};
