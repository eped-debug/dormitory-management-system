'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    { spawnSync } = require('node:child_process');
const { Pool } = require('pg'),
    { PROJECT_ROOT, DATABASE_URL } = require('../src/config/env');
const { validateInstallSql } = require('./init-database');
async function counts(client) {
    const rows = (
        await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
    ).rows;
    const result = {};
    for (const { tablename } of rows) {
        const name = '"' + tablename.replace(/"/g, '""') + '"';
        result[tablename] = String(
            (await client.query('SELECT count(*)::text AS n FROM public.' + name)).rows[0].n,
        );
    }
    return result;
}
async function fingerprints(client, tables) {
    const result = {};
    for (const table of tables) {
        const name = '"' + table.replace(/"/g, '""') + '"';
        const row = table === 'tenancies' ? "(to_jsonb(t)-'dorm_id')" : 'to_jsonb(t)';
        result[table] = (
            await client.query(
                'SELECT md5(COALESCE(string_agg(md5((' +
                    row +
                    ")::text),'' ORDER BY md5((" +
                    row +
                    ")::text)),'')) AS digest FROM public." +
                    name +
                    ' t',
            )
        ).rows[0].digest;
    }
    return result;
}
async function applyMigration(client) {
    const sql = validateInstallSql(fs.readFileSync(path.join(__dirname, 'migrations/20261027.sql'), 'utf8'));
    const triggers = validateInstallSql(
        fs.readFileSync(path.join(PROJECT_ROOT, 'functions_triggers.sql'), 'utf8'),
    ).replace(/^(BEGIN|COMMIT);\s*$/gm, '');
    await client.query('BEGIN');
    try {
        await client.query("SET LOCAL lock_timeout='5s'");
        await client.query("SET LOCAL statement_timeout='60s'");
        await client.query("SELECT pg_advisory_xact_lock(hashtext('dorm-schema-20261027'))");
        const before = await counts(client);
        if (Object.keys(before).length !== 32)
            throw Error('คาดว่าฐานเดิมต้องมี 32 ตาราง กรุณาตรวจรุ่นฐานข้อมูลก่อน');
        const originalData = await fingerprints(client, Object.keys(before));
        await client.query(sql);
        await client.query(triggers);
        const after = await counts(client);
        if (JSON.stringify(before) !== JSON.stringify(after))
            throw Error('จำนวนแถวเปลี่ยนระหว่าง migration ย้อนกลับแล้ว');
        const preservedData = await fingerprints(client, Object.keys(after));
        if (JSON.stringify(originalData) !== JSON.stringify(preservedData))
            throw Error('ข้อมูลเดิมเปลี่ยนระหว่าง migration ย้อนกลับแล้ว');
        const missing = (await client.query('SELECT count(*)::int AS n FROM tenancies WHERE dorm_id IS NULL'))
            .rows[0].n;
        if (missing) throw Error('เติม dorm_id ไม่ครบ');
        await client.query('COMMIT');
        return { before, after, tables: Object.keys(after).length, originalDataPreserved: true };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    }
}
function createBackup({ directory, pgBin = process.env.PG_BIN || 'D:/Program/PostgreSQL/18/bin' } = {}) {
    fs.mkdirSync(directory, { recursive: true });
    const backup = path.join(directory, 'database-before.dump');
    const url = new URL(DATABASE_URL);
    const env = {
        ...process.env,
        PGPASSWORD: decodeURIComponent(url.password),
        PGSSLMODE: url.searchParams.get('sslmode') || process.env.PGSSLMODE || 'prefer',
    };
    const args = [
        '--format=custom',
        '--no-password',
        '--host',
        url.hostname,
        '--port',
        url.port || '5432',
        '--username',
        decodeURIComponent(url.username),
        '--dbname',
        decodeURIComponent(url.pathname.slice(1)),
        '--file',
        backup,
    ];
    const run = spawnSync(path.join(pgBin, process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump'), args, {
        env,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 120000,
    });
    if (run.error || run.status !== 0 || !fs.existsSync(backup) || fs.statSync(backup).size < 100)
        throw Error(
            'สำรองด้วย pg_dump ไม่สำเร็จ จึงยังไม่แก้ฐานข้อมูล (' +
                (run.error?.code || 'exit ' + run.status) +
                ')',
        );
    const verify = spawnSync(
        path.join(pgBin, process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore'),
        ['--list', backup],
        { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    if (verify.error || verify.status !== 0) throw Error('ตรวจแฟ้มสำรองไม่ผ่าน จึงยังไม่แก้ฐานข้อมูล');
    fs.writeFileSync(
        path.join(directory, 'restore-instructions.txt'),
        'Backup: ' +
            backup +
            '\nUse pg_restore against a separate empty database for recovery verification. This migration does not drop the existing database.\n',
    );
    return backup;
}
async function main() {
    const pool = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
    let client;
    try {
        client = await pool.connect();
        const target = (
            await client.query(
                "SELECT current_database() AS database,current_setting('server_version') AS version",
            )
        ).rows[0];
        if (!process.argv.includes('--apply')) {
            console.log(
                JSON.stringify(
                    {
                        mode: 'check',
                        target,
                        counts: await counts(client),
                        hasDormId:
                            (
                                await client.query(
                                    "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tenancies' AND column_name='dorm_id'",
                                )
                            ).rowCount > 0,
                    },
                    null,
                    2,
                ),
            );
            return;
        }
        const directory = path.join(PROJECT_ROOT, 'backups', 'schema-database-20261027-' + Date.now());
        const backup = createBackup({ directory });
        const result = await applyMigration(client);
        fs.writeFileSync(
            path.join(directory, 'migration-result.json'),
            JSON.stringify({ target, backup, ...result }, null, 2),
        );
        console.log(JSON.stringify({ migrated: true, target, backup, ...result }, null, 2));
    } finally {
        client?.release();
        await pool.end();
    }
}
module.exports = { applyMigration, counts };
if (require.main === module)
    main().catch((e) => {
        console.error('Migration failed: ' + e.message);
        process.exitCode = 1;
    });
