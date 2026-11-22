'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict'),
    { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { PROJECT_ROOT, DATABASE_URL } = require('../src/config/env');
const directory = path.join(PROJECT_ROOT, 'database/reference-20261103');
const strip = (s) => s.replace(/^(BEGIN|COMMIT);\s*$/gm, '');
const quote = (s) => '"' + s.replace(/"/g, '""') + '"';
async function snapshot(db) {
    const result = {};
    for (const { table_name } of (
        await db.query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
        )
    ).rows) {
        result[table_name] = (
            await db.query('SELECT to_jsonb(t) AS data FROM ' + quote(table_name) + ' t')
        ).rows.map((x) => x.data);
    }
    return result;
}
function normalized(table, row) {
    const r = { ...row };
    const remove = {
        dorms: ['bank_name', 'bank_account_number', 'bank_account_name'],
        dorm_settings: ['registration_hold_days'],
        dorm_memberships: require('../src/config/permissions').PERMISSIONS,
        staff_invitations: ['permissions', 'validity_days_applied'],
        rooms: ['water_billing_type'],
        tenant_registrations: [
            'liff_user_id',
            'full_name',
            'phone',
            'hold_days_applied',
            'hold_expires_at',
            'expired_at',
            'cancelled_by_liff_user_id',
        ],
        meter_photo_batches: ['tenancy_id'],
        meter_readings: ['tenancy_id'],
        dorm_document_requirements: ['document_name'],
    };
    for (const k of remove[table] || []) delete r[k];
    if (table === 'tenants') {
        r.line_liff_user_id = r.liff_user_id;
        delete r.liff_user_id;
        r.line_oa_user_id = r.oa_user_id;
        delete r.oa_user_id;
    }
    if (['room_type_prices', 'dorm_charge_prices'].includes(table)) {
        r.effective_from = r.effective_month;
        delete r.effective_month;
    }
    return r;
}
function verify(before, after) {
    for (const [table, rows] of Object.entries(before)) {
        if (table === 'tenancy_rent_prices') continue;
        if (!after[table]) throw Error('Table lost: ' + table);
        if (table !== 'tenants' && rows.length !== after[table].length)
            throw Error('Row count changed: ' + table);
        for (const row of rows) {
            const expected = normalized(table, row);
            if (
                !after[table].some((actual) =>
                    Object.entries(expected).every(([k, v]) =>
                        require('node:util').isDeepStrictEqual(actual[k], v),
                    ),
                )
            )
                throw Error('Original row changed: ' + table);
        }
    }
    for (const m of before.dorm_memberships) {
        const actual = after.dorm_membership_permissions
            .filter((x) => x.membership_id === m.membership_id)
            .map((x) => after.permissions.find((p) => p.permission_id === x.permission_id).permission_code)
            .sort();
        const expected = require('../src/config/permissions')
            .PERMISSIONS.filter((p) => m[p])
            .sort();
        assert.deepEqual(actual, expected, 'Staff permissions changed');
    }
    for (const i of before.staff_invitations) {
        const actual = after.staff_invitation_permissions
            .filter((x) => x.invitation_id === i.invitation_id)
            .map((x) => after.permissions.find((p) => p.permission_id === x.permission_id).permission_code)
            .sort();
        assert.deepEqual(
            actual,
            Object.keys(i.permissions)
                .filter((k) => i.permissions[k])
                .sort(),
            'Invitation permissions changed',
        );
    }
    for (const d of before.dorms.filter((x) => x.bank_name))
        assert.ok(
            after.dorm_bank_accounts.some(
                (x) =>
                    x.dorm_id === d.dorm_id &&
                    x.bank_name === d.bank_name &&
                    x.bank_account_number === d.bank_account_number &&
                    x.bank_account_name === d.bank_account_name,
            ),
            'Bank account lost',
        );
    for (const r of before.tenant_registrations) {
        const actual = after.tenant_registrations.find((x) => x.registration_id === r.registration_id);
        assert.ok(
            after.tenants.some(
                (t) =>
                    t.tenant_id === actual.tenant_id &&
                    t.dorm_id === r.dorm_id &&
                    t.line_liff_user_id === r.liff_user_id,
            ),
            'Registration identity lost',
        );
    }
}
async function applyMigration(db, { rollback = false } = {}) {
    const migration = strip(fs.readFileSync(path.join(directory, 'migration_v2.sql'), 'utf8'));
    if (/\bDROP\s+(SCHEMA|DATABASE)\b|\bTRUNCATE\b/i.test(migration.replace(/--[^\n]*/g, '')))
        throw Error('Unsafe SQL');
    await db.query('BEGIN');
    try {
        await db.query("SET LOCAL lock_timeout='5s'");
        await db.query("SET LOCAL statement_timeout='60s'");
        await db.query("SELECT pg_advisory_xact_lock(hashtext('dorm-schema-v2-20261103'))");
        if ((await db.query("SELECT to_regclass('public.document_types') AS version")).rows[0].version)
            throw Error('Schema v2 is already installed');
        const before = await snapshot(db);
        if (Object.keys(before).length !== 32) throw Error('Expected 32 original tables');
        if (before.tenant_registrations.some((r) => r.status === 'expired'))
            throw Error('Expired registrations require an explicit conversion before migration');
        if (
            before.rooms.some(
                (r) =>
                    r.water_billing_type !==
                    before.dorm_settings.find((s) => s.dorm_id === r.dorm_id)?.default_water_billing,
            )
        )
            throw Error('Per-room water overrides require review');
        if (before.dorm_settings.some((s) => s.invoice_send_day > 28))
            throw Error('Sending days 29–31 require review');
        // Retire the explicitly documented legacy guards; the new team trigger file is authoritative.
        for (const { table_name, trigger_name } of (
            await db.query(
                "SELECT c.relname AS table_name,t.tgname AS trigger_name FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname='public' AND NOT t.tgisinternal AND (p.proname='set_updated_at' OR t.tgname IN('guard_room_limit','guard_stay','guard_membership','guard_reading'))",
            )
        ).rows)
            await db.query('DROP TRIGGER ' + quote(trigger_name) + ' ON ' + quote(table_name));
        for (const f of [
            'dorm_guard_room_limit',
            'dorm_guard_stay',
            'dorm_guard_membership',
            'dorm_guard_reading',
        ])
            await db.query('DROP FUNCTION IF EXISTS ' + quote(f) + '()');
        await db.query(migration);
        await db.query(
            strip(
                fs.readFileSync(
                    path.join(PROJECT_ROOT, 'database/reference-20261123/functions-before-v3.sql'),
                    'utf8',
                ),
            ),
        );
        await db.query(fs.readFileSync(path.join(PROJECT_ROOT, 'database/repair-equipment.sql'), 'utf8'));
        const after = await snapshot(db);
        if (Object.keys(after).length !== 36) throw Error('Expected 36 v2 tables');
        verify(before, after);
        await db.query(rollback ? 'ROLLBACK' : 'COMMIT');
        return {
            tables: 36,
            rolledBack: rollback,
            originalFieldsVerified: true,
            before: Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v.length])),
            after: Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v.length])),
            archivedRentRows: before.tenancy_rent_prices.length,
        };
    } catch (e) {
        await db.query('ROLLBACK');
        throw e;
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
    const client = await pool.connect();
    try {
        if (
            (await client.query("SELECT to_regclass('public.document_types') AS installed")).rows[0].installed
        ) {
            const version = (
                await client.query(
                    "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public'",
                )
            ).rows[0];
            const extension = (
                await client.query(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='issues' AND column_name='room_equipment_id'",
                )
            ).rowCount;
            if (version.tables !== 36 || !extension)
                throw Error('Schema v2 exists but application additions need review');
            console.log(JSON.stringify({ installed: true, tables: 36 }));
            return;
        }
        const dir = path.join(PROJECT_ROOT, 'backups', 'schema-v2-20261103-' + Date.now());
        if (!process.argv.includes('--apply')) {
            const result = await applyMigration(client, { rollback: true });
            console.log(JSON.stringify({ mode: 'dry-run', ...result }, null, 2));
            return;
        }
        const backup = createBackup({ directory: dir });
        const result = await applyMigration(client);
        fs.writeFileSync(
            path.join(dir, 'migration-result.json'),
            JSON.stringify({ backup, ...result }, null, 2),
        );
        console.log(JSON.stringify({ backup, ...result }, null, 2));
    } finally {
        client.release();
        await pool.end();
    }
}
module.exports = { applyMigration, snapshot, verify, createBackup };
if (require.main === module)
    main().catch((e) => {
        console.error('Migration failed: ' + e.message);
        process.exitCode = 1;
    });
