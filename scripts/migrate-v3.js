'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict');
const { Pool } = require('pg');
const { PROJECT_ROOT, DATABASE_URL } = require('../src/config/env');
const { snapshot, createBackup } = require('./migrate-v2');
const source = path.join(PROJECT_ROOT, 'database/reference-20261123');
const strip = (s) => s.replace(/^\s*(BEGIN|COMMIT);\s*$/gim, '');
const removed = new Set([
    'staff_invitations',
    'staff_invitation_permissions',
    'document_types',
    'bill_penalty_policies',
]);
const removedColumns = {
    dorm_settings: ['staff_invitation_valid_days'],
    dorm_document_requirements: ['document_type_id'],
    room_equipment: ['condition', 'damage_description', 'checked_by_admin_id', 'checked_at'],
    bill_items: ['amount'],
    dorm_penalty_policies: ['grace_period_days'],
};
async function applyMigration(db, { rollback = false, archiveDirectory } = {}) {
    await db.query('BEGIN');
    try {
        await db.query("SET LOCAL lock_timeout='5s'");
        await db.query("SET LOCAL statement_timeout='90s'");
        await db.query("SELECT pg_advisory_xact_lock(hashtext('dorm-schema-v3-20261123'))");
        const names = (
            await db.query(
                "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
            )
        ).rows.map((r) => r.table_name);
        if (names.length !== 36 || !names.includes('staff_invitations'))
            throw Error('Expected the existing 36-table schema; no migration applied');
        await db.query(
            'LOCK TABLE ' +
                names.map((n) => '"' + n.replaceAll('"', '""') + '"').join(',') +
                ' IN ACCESS EXCLUSIVE MODE',
        );
        const before = await snapshot(db);
        const keys = (
            await db.query(
                "SELECT c.relname AS name,array_agg(a.attname::text ORDER BY k.ord) AS cols FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.attnum WHERE ns.nspname='public' AND i.indisprimary GROUP BY c.relname",
            )
        ).rows;
        if (archiveDirectory) {
            fs.mkdirSync(archiveDirectory, { recursive: true });
            fs.writeFileSync(
                path.join(archiveDirectory, 'rows-before-v3.json'),
                JSON.stringify(before, null, 2),
            );
        }
        await db.query(strip(fs.readFileSync(path.join(source, 'migration okii.sql'), 'utf8')));
        await db.query(fs.readFileSync(path.join(source, 'migration-extra.sql'), 'utf8'));
        await db.query(strip(fs.readFileSync(path.join(PROJECT_ROOT, 'functions_triggers.sql'), 'utf8')));
        const after = await snapshot(db);
        assert.equal(Object.keys(after).length, 33, 'Expected 33 tables');
        for (const [table, rows] of Object.entries(before)) {
            if (removed.has(table)) continue;
            assert.ok(after[table], table + ' missing');
            if (table !== 'audit_logs')
                assert.equal(after[table].length, rows.length, table + ' row count changed');
            const pk = keys.find((k) => k.name === table).cols;
            const identity = (row) => JSON.stringify(pk.map((k) => row[k]));
            const lookup = new Map(after[table].map((row) => [identity(row), row]));
            for (const row of rows) {
                const actual = lookup.get(identity(row));
                assert.ok(actual, table + ' record lost');
                for (const [key, value] of Object.entries(row)) {
                    if (!(removedColumns[table] || []).includes(key))
                        assert.deepEqual(actual[key], value, table + '.' + key + ' changed');
                }
            }
        }
        for (const row of before.dorm_document_requirements) {
            const old = before.document_types.find((t) => t.document_type_id === row.document_type_id);
            const actual = after.dorm_document_requirements.find(
                (q) => q.requirement_id === row.requirement_id,
            );
            assert.equal(actual.document_name, old.document_name);
            assert.deepEqual(actual.accepted_file_types, old.accepted_file_types);
        }
        assert.equal(
            after.staff_registrations.length,
            before.dorm_memberships.length,
            'Existing staff memberships must be preserved',
        );
        await db.query(rollback ? 'ROLLBACK' : 'COMMIT');
        return {
            tables: 33,
            rolledBack: rollback,
            retainedDataVerified: true,
            archivedTables: [...removed],
            rowsBefore: Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v.length])),
            rowsAfter: Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v.length])),
        };
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    }
}
async function main() {
    const pool = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
    const db = await pool.connect();
    try {
        const version = await db.query("SELECT to_regclass('public.staff_registrations') AS installed");
        if (version.rows[0].installed) {
            const count = (
                await db.query(
                    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
                )
            ).rows[0].n;
            if (count !== 33) throw Error('Staff registrations exist but schema does not have 33 tables');
            console.log(JSON.stringify({ installed: true, tables: 33 }));
            return;
        }
        const apply = process.argv.includes('--apply');
        let dir;
        if (apply) {
            dir = path.join(PROJECT_ROOT, 'backups', 'database-v3-' + Date.now());
            createBackup({ directory: dir });
        }
        const result = await applyMigration(db, { rollback: !apply, archiveDirectory: dir });
        if (dir) fs.writeFileSync(path.join(dir, 'migration-result.json'), JSON.stringify(result, null, 2));
        console.log(
            JSON.stringify({ mode: apply ? 'applied' : 'dry-run', backupDirectory: dir, ...result }, null, 2),
        );
    } finally {
        db.release();
        await pool.end();
    }
}
module.exports = { applyMigration };
if (require.main === module)
    main().catch((e) => {
        console.error('Migration failed: ' + e.message);
        process.exitCode = 1;
    });
