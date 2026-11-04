'use strict';
const crypto = require('node:crypto');
const { ENCRYPTION_KEY } = require('../config/env');
function encryptSecret(text) {
    if (!text) return '';
    try {
        const iv = crypto.randomBytes(16);
        const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
        const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
        let encrypted = cipher.update(text, 'utf8', 'hex');
        encrypted += cipher.final('hex');
        return iv.toString('hex') + ':' + encrypted;
    } catch (e) {
        return text;
    }
}
function decryptSecret(encryptedText) {
    if (!encryptedText) return '';
    try {
        if (!encryptedText.includes(':')) return encryptedText;
        const [ivHex, encrypted] = encryptedText.split(':');
        const iv = Buffer.from(ivHex, 'hex');
        const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
        const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
        let decrypted = decipher.update(encrypted, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    } catch (e) {
        return encryptedText;
    }
}
module.exports = { encryptSecret, decryptSecret };
