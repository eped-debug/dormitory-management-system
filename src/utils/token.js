'use strict';
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const { JWT_SECRET } = require('../config/env');
function generateToken(admin) {
    return jwt.sign(
        {
            admin_id: admin.admin_id,
            email: admin.email,
            full_name: admin.full_name,
            phone: admin.phone,
        },
        JWT_SECRET,
        {
            expiresIn: '30d',
        },
    );
}
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
module.exports = { generateToken, hash };
