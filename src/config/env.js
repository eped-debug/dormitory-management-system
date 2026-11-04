'use strict';
const path = require('node:path');
const PROJECT_ROOT = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(PROJECT_ROOT, '.env') });
module.exports = {
    PROJECT_ROOT,
    PORT: process.env.PORT || 3000,
    JWT_SECRET: process.env.JWT_SECRET || 'dorm_management_secret_key_2026',
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || 'dorm_secure_encryption_key_32_bytes!!',
    DATABASE_URL:
        process.env.DATABASE_URL ||
        `postgresql://${process.env.DB_USER || 'postgres'}:${process.env.DB_PASSWORD || ''}@${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || 'dorm_management_db'}`,
};
