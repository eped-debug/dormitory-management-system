'use strict';
const { Pool, types } = require('pg');
// PostgreSQL DATE represents a calendar day, not an instant in UTC.
types.setTypeParser(1082, (value) => value);
const { DATABASE_URL } = require('./env');
function createDatabase() {
    const pool = new Pool({ connectionString: DATABASE_URL });
    const database = { pool, available: false, error: 'กำลังเชื่อมต่อฐานข้อมูล' };
    database.ready = pool
        .query('SELECT NOW()')
        .then(() => {
            database.available = true;
            database.error = null;
            return true;
        })
        .catch(() => {
            database.error = 'เชื่อมต่อ PostgreSQL ไม่สำเร็จ กรุณาตรวจ DATABASE_URL และเริ่มระบบใหม่';
            console.error(database.error);
            return false;
        });
    return database;
}
module.exports = { createDatabase };
