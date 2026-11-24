'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const { applyMigration } = require('../scripts/migrate-v3');
const root = path.resolve(__dirname, '..');
const adapt = (db) => ({
    query: async (sql, params) => {
        const r =
            params === undefined ? (await db.exec(sql)).at(-1) || { rows: [] } : await db.query(sql, params);
        return { ...r, rowCount: r.affectedRows ?? r.rows.length };
    },
});
(async () => {
    const db = new PGlite();
    try {
        for (const file of [
            'database/reference-20261123/schema-before-v3.sql',
            'database/reference-20261123/functions-before-v3.sql',
            'database/repair-equipment.sql',
        ])
            await db.exec(fs.readFileSync(path.join(root, file), 'utf8'));
        await db.exec(`
INSERT INTO admins(full_name,email,phone,password_hash,role) VALUES('Owner','owner@test.example','0800000000','fake','owner'),('Staff','staff@test.example','0800000001','fake','staff');
INSERT INTO dorms(owner_admin_id,name,address,province,district,subdistrict,postal_code) VALUES(1,'Dorm','Address','P','D','S','10100');
INSERT INTO dorm_settings(dorm_id,staff_invitation_valid_days) VALUES(1,3);
INSERT INTO dorm_memberships(dorm_id,admin_id) VALUES(1,2);
INSERT INTO document_types(document_name) VALUES('Identity');
INSERT INTO dorm_document_requirements(dorm_id,document_type_id) VALUES(1,1);
INSERT INTO staff_invitations(dorm_id,invited_by_admin_id,email,token_hash,expires_at) VALUES(1,1,'invite@test.example',repeat('a',64),now()+interval '3 days');
INSERT INTO room_types(dorm_id,type_name) VALUES(1,'Standard');
INSERT INTO room_type_prices(room_type_id,price,effective_from,created_by_admin_id) VALUES(1,1000,'2026-01-01',1);
INSERT INTO rooms(dorm_id,room_number,floor,room_type_id) VALUES(1,'101',1,1);
INSERT INTO tenants(dorm_id,line_liff_user_id,full_name,phone) VALUES(1,'Utest','Tenant','0800000002');
INSERT INTO tenancies(dorm_id,tenant_id,room_id,started_at) VALUES(1,1,1,'2026-01-02');
INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,issued_at) VALUES(1,'2026-01-01','2026-02-10',1000,'issued',now());
INSERT INTO bill_items(bill_id,item_name,quantity,unit_price) VALUES(1,'Rent',1,1000);
INSERT INTO dorm_penalty_policies(dorm_id,penalty_type,penalty_rate,grace_period_days,effective_from,created_by_admin_id,reason) VALUES(1,'daily',10,3,'2026-01-01',1,'Original');
INSERT INTO bill_penalty_policies(bill_id,source_policy_id,penalty_type,penalty_rate,grace_period_days,effective_from,reason) VALUES(1,1,'daily',10,3,'2026-01-01','Original');
`);
        const dry = await applyMigration(adapt(db), { rollback: true });
        assert.equal(dry.tables, 33);
        assert.ok((await db.query("SELECT to_regclass('public.staff_invitations') AS t")).rows[0].t);
        const result = await applyMigration(adapt(db));
        assert.equal(result.tables, 33);
        assert.ok(result.retainedDataVerified);
        assert.equal(
            (await db.query('SELECT status,dorm_id,membership_id FROM staff_registrations')).rows[0].status,
            'approved',
        );
        assert.equal(
            (await db.query('SELECT document_name FROM dorm_document_requirements')).rows[0].document_name,
            'Identity',
        );
        assert.equal(
            (
                await db.query(
                    "SELECT new_data->>'grace_period_days' AS g FROM audit_logs WHERE action='billing.penalty_snapshot'",
                )
            ).rows[0].g,
            '3',
        );
        assert.equal(
            (await db.query('SELECT round(quantity*unit_price,2)::int AS amount FROM bill_items')).rows[0]
                .amount,
            1000,
        );
        await db.close();
        const fresh = new PGlite();
        try {
            for (const file of ['schema.sql', 'functions_triggers.sql', 'database/repair-equipment.sql'])
                await fresh.exec(fs.readFileSync(path.join(root, file), 'utf8'));
            assert.equal(
                (
                    await fresh.query(
                        "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'",
                    )
                ).rows[0].n,
                33,
            );
        } finally {
            await fresh.close();
        }
        console.log(
            'Schema v3: rollback, preservation, staff backfill, document conversion, legacy penalties and fresh 33-table install passed.',
        );
    } finally {
        if (!db.closed) await db.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
