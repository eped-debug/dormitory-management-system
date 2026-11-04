'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    listRooms: createController(service.listRooms),
    createRoom: createController(service.createRoom),
    createRoomBatch: createController(service.createRoomBatch),
    updateRoom: createController(service.updateRoom),
    removeRoom: createController(service.removeRoom),
});
