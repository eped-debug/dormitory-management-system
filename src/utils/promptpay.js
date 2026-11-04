'use strict';
function crc16(data) {
    let crc = 0xffff;
    for (let i = 0; i < data.length; i++) {
        let c = data.charCodeAt(i);
        crc ^= c << 8;
        for (let j = 0; j < 8; j++) {
            if (crc & 0x8000) {
                crc = ((crc << 1) ^ 0x1021) & 0xffff;
            } else {
                crc = (crc << 1) & 0xffff;
            }
        }
    }
    let hex = crc.toString(16).toUpperCase();
    return hex.padStart(4, '0');
}
function generatePromptPayPayload(promptpayId, amount) {
    if (!promptpayId) return '';
    const cleanId = promptpayId.replace(/[^0-9]/g, '');
    let target = '';
    let tag = '';
    if (cleanId.length === 10) {
        target = '0066' + cleanId.substring(1);
        tag = '01';
    } else if (cleanId.length === 13) {
        target = cleanId;
        tag = '02';
    } else {
        return '';
    }
    const targetSubtag = tag + ('00' + target.length).slice(-2) + target;
    const subAid = '0016A000000677010111';
    const tag29Value = subAid + targetSubtag;
    const tag29 = '29' + ('00' + tag29Value.length).slice(-2) + tag29Value;
    let payload = '000201';
    payload += amount && parseFloat(amount) > 0 ? '010212' : '010211';
    payload += tag29;
    payload += '5303764';
    if (amount && parseFloat(amount) > 0) {
        const amtStr = parseFloat(amount).toFixed(2);
        payload += '54' + ('00' + amtStr.length).slice(-2) + amtStr;
    }
    payload += '5802TH';
    payload += '6304';
    payload += crc16(payload);
    return payload;
}
module.exports = { generatePromptPayPayload };
