'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { PROJECT_ROOT } = require('../config/env');
const folders = ['invoices', 'meters', 'slips', 'documents', 'repairs'];
function ensureUploadDirectories() {
    for (const folder of folders)
        fs.mkdirSync(path.join(PROJECT_ROOT, 'public', 'uploads', folder), { recursive: true });
}
function saveBase64File(base64Data, subFolder, filePrefix = 'file') {
    if (!base64Data) return null;
    try {
        const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        let ext = 'jpg';
        let dataBuffer;
        if (matches && matches.length === 3) {
            const mime = matches[1];
            if (!['image/png', 'image/jpeg', 'application/pdf'].includes(mime))
                throw new Error('รองรับ JPG, PNG และ PDF เท่านั้น');
            if (mime.includes('png')) ext = 'png';
            else if (mime.includes('pdf')) ext = 'pdf';
            else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
            dataBuffer = Buffer.from(matches[2], 'base64');
        } else {
            throw new Error('กรุณาแนบไฟล์เป็น data URL');
        }
        if (!dataBuffer.length || dataBuffer.length > 8 * 1024 * 1024)
            throw new Error('ขนาดไฟล์ไม่ถูกต้อง (สูงสุด 8 MB)');
        if (ext === 'png' && dataBuffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
            throw new Error('ไฟล์ PNG ไม่ถูกต้อง');
        if (ext === 'jpg' && dataBuffer.subarray(0, 3).toString('hex') !== 'ffd8ff')
            throw new Error('ไฟล์ JPG ไม่ถูกต้อง');
        if (ext === 'pdf' && dataBuffer.subarray(0, 5).toString() !== '%PDF-')
            throw new Error('ไฟล์ PDF ไม่ถูกต้อง');
        const fileName = `${filePrefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
        const filePath = path.join(PROJECT_ROOT, 'public/uploads', subFolder, fileName);
        fs.writeFileSync(filePath, dataBuffer);
        return `/uploads/${subFolder}/${fileName}`;
    } catch (err) {
        console.error('File save error:', err);
        return null;
    }
}
module.exports = { saveBase64File, ensureUploadDirectories };
