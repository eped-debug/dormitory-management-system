'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { PROJECT_ROOT, DATABASE_URL } = require('../src/config/env');
function validateInstallSql(sql) {
    const statements = sql.replace(/--[^\r\n]*/g, '');
    if (/\bDROP\s+(?:SCHEMA|DATABASE|TABLE)\b|\bTRUNCATE\b/i.test(statements))
        throw new Error('ปฏิเสธไฟล์ติดตั้งที่มีคำสั่งลบ schema ฐานข้อมูล หรือตาราง');
    return sql;
}
async function initializeDatabase({ pool: providedPool, logger = console } = {}) {
    const pool = providedPool || new Pool({ connectionString: DATABASE_URL });
    let client,
        started = false;
    try {
        client = await pool.connect();
        const existing = await client.query(
            "SELECT 1 FROM information_schema.tables WHERE table_schema='public' LIMIT 1",
        );
        if (existing.rowCount)
            throw new Error(
                'ฐานข้อมูลมีตารางอยู่แล้ว ใช้ฐานข้อมูลใหม่สำหรับ schema 36 ตาราง และย้ายข้อมูลด้วยแผน migration แยกต่างหาก',
            );
        const sources = ['schema.sql', 'functions_triggers.sql', 'database/repair-equipment.sql'].map(
            (file) =>
                validateInstallSql(fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8')).replace(
                    /^(BEGIN|COMMIT);\s*$/gm,
                    '',
                ),
        );
        await client.query('BEGIN');
        started = true;
        for (const sql of sources) {
            await client.query(sql);
        }
        const count = (
            await client.query(
                "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'",
            )
        ).rows[0].n;
        if (count !== 36) throw new Error('ติดตั้งไม่ครบ 36 ตาราง ย้อนกลับการติดตั้งแล้ว');
        await client.query('COMMIT');
        started = false;
        logger.log('สร้าง schema 36 ตารางและ database guards สำเร็จ');
    } catch (error) {
        if (started) await client.query('ROLLBACK');
        throw error;
    } finally {
        if (client) client.release();
        if (!providedPool) await pool.end();
    }
}
module.exports = { initializeDatabase, validateInstallSql };
if (require.main === module)
    initializeDatabase().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
