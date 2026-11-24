'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const { applyMigration } = require('../scripts/migrate-v2');
let checks = 0;
const ok = (v, m) => {
    assert.ok(v, m);
    checks++;
};
const client = (db) => ({
    query: async (sql, params) => {
        const r =
            params === undefined ? (await db.exec(sql)).at(-1) || { rows: [] } : await db.query(sql, params);
        return { ...r, rowCount: r.affectedRows ?? r.rows.length };
    },
});
async function oldDatabase() {
    const db = new PGlite();
    for (const f of ['schema-before-v2.sql', 'functions-before-v2.sql'])
        await db.exec(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
    await db.exec(`
 INSERT INTO admins(email,password_hash,role,full_name,phone) VALUES('owner@test.example','test','owner','Owner','0800000000'),('staff@test.example','test','staff','Staff','0800000001');
 INSERT INTO dorms(owner_admin_id,name,address,province,district,subdistrict,postal_code,bank_name,bank_account_number,bank_account_name) VALUES(1,'Dorm','Address','Province','District','Subdistrict','10100','Test bank','123456789','Owner');
 INSERT INTO dorm_settings(dorm_id,registration_hold_days,staff_invitation_valid_days) VALUES(1,7,3);
 INSERT INTO room_types(dorm_id,type_name) VALUES(1,'Air');
 INSERT INTO room_type_prices(room_type_id,price,effective_month,created_by_admin_id) VALUES(1,3500,'2026-01-01',1);
 INSERT INTO rooms(dorm_id,room_number,floor,room_type_id,status) VALUES(1,'101',1,1,'occupied'),(1,'102',1,1,'vacant');
 INSERT INTO tenants(dorm_id,liff_user_id,oa_user_id,oa_linked_at,full_name,phone) VALUES(1,'Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',now(),'Tenant','0800000002');
 INSERT INTO tenancies(dorm_id,tenant_id,room_id,started_at) VALUES(1,1,1,'2026-01-02');
 INSERT INTO tenancy_rent_prices(tenancy_id,rent_amount,effective_month,created_by_admin_id) VALUES(1,3500,'2026-01-01',1);
 INSERT INTO tenant_registrations(dorm_id,liff_user_id,full_name,phone,requested_room_id) VALUES(1,'Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','Applicant','0800000003',2);
 INSERT INTO dorm_memberships(dorm_id,admin_id,can_review_water,can_review_registrations) VALUES(1,2,true,true);
 INSERT INTO staff_invitations(dorm_id,invited_by_admin_id,email,token_hash,permissions) VALUES(1,1,'invite@test.example','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','{"can_manage_repairs":true}');
 INSERT INTO dorm_document_requirements(dorm_id,document_name) VALUES(1,'Identity');
 INSERT INTO room_equipment(room_id,equipment_name) VALUES(1,'Air conditioner');
 INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,issued_at) VALUES(1,'2026-01-01','2026-02-10',3500,'issued',now());
 INSERT INTO bill_items(bill_id,item_name,quantity,unit_price) VALUES(1,'Rent',1,3500);
 `);
    return db;
}
(async () => {
    let db = await oldDatabase();
    try {
        const preview = await applyMigration(client(db), { rollback: true });
        ok(preview.rolledBack, 'dry run rolled back');
        ok(
            (await db.query("SELECT to_regclass('document_types') AS t")).rows[0].t === null,
            'dry run has no permanent changes',
        );
        const result = await applyMigration(client(db));
        ok(result.tables === 36 && result.originalFieldsVerified, 'v2 migration preserves all retained data');
        ok(
            (await db.query('SELECT count(*)::int AS n FROM tenants')).rows[0].n === 2,
            'pending applicants converted to tenants',
        );
        ok(
            (await db.query('SELECT line_liff_user_id FROM tenants WHERE tenant_id=1')).rows[0]
                .line_liff_user_id === 'Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            'LINE identity retained',
        );
        ok(
            (await db.query('SELECT count(*)::int AS n FROM dorm_bank_accounts')).rows[0].n === 1,
            'bank account migrated',
        );
        ok(
            (await db.query('SELECT count(*)::int AS n FROM dorm_membership_permissions')).rows[0].n === 2,
            'staff grants migrated',
        );
        ok(
            (await db.query('SELECT count(*)::int AS n FROM staff_invitation_permissions')).rows[0].n === 1,
            'invitation grants migrated',
        );
        ok(
            (
                await db.query(
                    'SELECT dt.document_name FROM dorm_document_requirements q JOIN document_types dt USING(document_type_id)',
                )
            ).rows[0].document_name === 'Identity',
            'document catalog migrated',
        );
        ok(
            (await db.query("SELECT to_regclass('tenancy_rent_prices') AS t")).rows[0].t === null,
            'old rent table removed',
        );
        ok(
            (await db.query('SELECT category_name FROM room_equipment')).rows[0].category_name === null,
            'legacy equipment not assigned a fabricated category',
        );
        await db.exec(
            "INSERT INTO room_type_prices(room_type_id,price,effective_from,created_by_admin_id) VALUES(1,4000,'2026-11-15',1)",
        );
        const rate = (
            await require('../src/models/billing.model').findTenancyRentPricesForGenerateInvoices(
                client(db),
                [1, '2026-12-01'],
            )
        ).rows[0];
        ok(Number(rate.rent_amount) === 3500, 'old stay keeps move-in rate after a mid-month increase');
        await assert.rejects(
            () => db.exec("UPDATE room_type_prices SET price=9999 WHERE effective_from='2026-01-01'"),
            /existing stay/,
        );
        checks++;
        await assert.rejects(
            () =>
                db.exec(
                    "INSERT INTO issues(tenant_id,tenancy_id,room_id,category,description) VALUES(1,1,1,'water','Leak')",
                ),
            /before-repair photo/,
        );
        checks++;
        await db.exec("UPDATE room_equipment SET category_name='Electrical' WHERE room_equipment_id=1");
        await db.exec(
            "INSERT INTO issues(tenant_id,tenancy_id,room_id,category,description,image_url,room_equipment_id) VALUES(1,1,1,'equipment','Broken','/before.png',1)",
        );
        await assert.rejects(
            () =>
                db.exec(
                    "UPDATE issues SET status='done',resolved_at=now() WHERE issue_id=(SELECT max(issue_id) FROM issues)",
                ),
            /after-repair photo/,
        );
        checks++;
        await db.exec(
            "UPDATE issues SET after_image_url='/after.png',status='done',resolved_at=now() WHERE issue_id=(SELECT max(issue_id) FROM issues)",
        );
        ok(
            (await db.query("SELECT equipment_name_snapshot FROM issues WHERE status='done'")).rows[0]
                .equipment_name_snapshot === 'Air conditioner',
            'equipment identity snapshotted',
        );
        await assert.rejects(() => applyMigration(client(db)), /already installed/);
        checks++;
    } finally {
        await db.close();
    }
    db = await oldDatabase();
    try {
        await db.exec('UPDATE dorm_settings SET invoice_send_day=31');
        await assert.rejects(() => applyMigration(client(db)), /29–31/);
        checks++;
        ok(
            (await db.query("SELECT to_regclass('document_types') AS t")).rows[0].t === null,
            'blocked migration rolls back',
        );
    } finally {
        await db.close();
    }
    const fresh = new PGlite();
    try {
        for (const f of [
            'database/reference-20261123/schema-before-v3.sql',
            'database/reference-20261123/functions-before-v3.sql',
            'database/repair-equipment.sql',
        ])
            await fresh.exec(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
        ok(
            (
                await fresh.query(
                    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'",
                )
            ).rows[0].n === 36,
            'fresh install has same 36-table design',
        );
    } finally {
        await fresh.close();
    }
    console.log('Schema v2 migration: ' + checks + ' checks passed.');
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
