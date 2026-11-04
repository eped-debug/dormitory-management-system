'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    updateRoomType: createController(service.updateRoomType),
    listRoomTypes: createController(service.listRoomTypes),
    createRoomType: createController(service.createRoomType),
    changeRoomTypePrice: createController(service.changeRoomTypePrice),
    getRoomTypePriceHistory: createController(service.getRoomTypePriceHistory),
    disableRoomType: createController(service.disableRoomType),
});
