'use strict';
const { fail } = require('./errors');
const { saveBase64File } = require('./uploads');
function repairPhoto(value, prefix) {
    if (typeof value !== 'string' || !/^data:image\/(?:jpeg|png);base64,/.test(value))
        throw fail('กรุณาถ่ายหรือแนบภาพ JPG/PNG');
    const url = saveBase64File(value, 'repairs', prefix);
    if (!url) throw fail('บันทึกภาพไม่สำเร็จ กรุณาตรวจไฟล์และขนาดไม่เกิน 8 MB');
    return url;
}
module.exports = { repairPhoto };
