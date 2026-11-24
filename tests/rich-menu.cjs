'use strict';
// Real Express and schema, isolated database; every LINE request is mocked.
const assert = require('node:assert/strict'),
    crypto = require('node:crypto');
process.env.BASE_URL = 'https://rich-menu-test.example';
process.env.JWT_SECRET = 'rich-menu-isolated-test';
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
class Pool {
    async query(sql, params) {
        const r = params === undefined ? (await db.exec(sql)).at(-1) : await db.query(sql, params);
        return { ...r, rowCount: r.affectedRows ?? r.rowCount ?? r.rows.length };
    }
    async connect() {
        return { query: this.query.bind(this), release() {} };
    }
    async end() {}
}
require('pg').Pool = Pool;
const axios = require('axios');
const created = [],
    uploads = [],
    defaults = [],
    linked = new Map(),
    deleted = [];
let failures = 0,
    uploadFails = false;
axios.get = async (url) => {
    if (url.includes('/richmenu/')) return { data: {} };
    throw Error('Unexpected GET ' + url);
};
axios.post = async (url, body, options) => {
    if (url.endsWith('/oauth2/v3/token')) return { data: { access_token: 'mock-token', expires_in: 900 } };
    if (url.endsWith('/v2/bot/richmenu')) {
        const id = 'richmenu-' + (created.length + 1);
        created.push({ id, body });
        return { data: { richMenuId: id } };
    }
    if (url.includes('/content')) {
        if (uploadFails) throw { response: { status: 500 } };
        assert.ok(Buffer.isBuffer(body));
        assert.equal(options.headers['Content-Type'], 'image/png');
        uploads.push(url);
        return { data: {} };
    }
    if (url.includes('/user/all/richmenu/')) {
        defaults.push(url.split('/').at(-1));
        return { data: {} };
    }
    if (url.includes('/user/') && url.includes('/richmenu/')) {
        if (failures-- > 0) throw { response: { status: 503 } };
        const m = url.match(/user\/(U[a-f0-9]+)\/richmenu\/(richmenu-\w+)/);
        linked.set(m[1], m[2]);
        return { data: {} };
    }
    if (url.endsWith('/message/push')) return { data: {} };
    throw Error('Unexpected POST ' + url);
};
axios.delete = async (url) => {
    deleted.push(url);
    const m = url.match(/user\/(U[a-f0-9]+)\/richmenu$/);
    if (m) linked.delete(m[1]);
    return { data: {} };
};
const ownerLine = 'U' + 'c'.repeat(32),
    staffLine = 'U' + 'd'.repeat(32),
    tenantLine = 'U' + 'a'.repeat(32),
    newLine = 'U' + 'e'.repeat(32),
    bot = 'U' + 'b'.repeat(32),
    secret = 'a'.repeat(32);
let server;
let checks = 0;
const ok = (v, m) => {
    assert.ok(v, m);
    checks++;
};
(async () => {
    const pool = new Pool();
    await require('../scripts/init-database').initializeDatabase({ pool, logger: { log() {} } });
    await db.exec(`INSERT INTO admins(email,password_hash,role,full_name,phone) VALUES
 ('owner@test.example','test','owner','Owner','0800000000'),('staff@test.example','test','staff','Staff','0800000001'),('other@test.example','test','owner','Other','0800000002');
 INSERT INTO dorms(owner_admin_id,name,address,province,district,subdistrict,postal_code) VALUES(1,'Dorm One','Address','P','D','S','10100'),(3,'Dorm Two','Address','P','D','S','10100');
 INSERT INTO dorm_settings(dorm_id) VALUES(1),(2);
 INSERT INTO dorm_memberships(dorm_id,admin_id) VALUES(1,2);
 INSERT INTO room_types(dorm_id,type_name) VALUES(1,'Standard');
 INSERT INTO room_type_prices(room_type_id,price,effective_from,created_by_admin_id) VALUES(1,3500,'2020-01-01',1);
 INSERT INTO rooms(dorm_id,room_number,floor,room_type_id) VALUES(1,'101',1,1),(1,'102',1,1);
 INSERT INTO tenants(dorm_id,line_liff_user_id,full_name,phone) VALUES(1,'${tenantLine}','Tenant','0800000003');
 INSERT INTO tenant_registrations(dorm_id,tenant_id,requested_room_id) VALUES(1,1,1);`);
    await require('../src/models/permission-rows').setPermissions(
        pool,
        'dorm_membership_permissions',
        'membership_id',
        1,
        { can_manage_repairs: true },
    );
    const { audit } = require('../src/services/audit.service');
    const ctx = { dormId: 1, actor: { admin_id: 1 } };
    await require('../src/models/line-connection.model').save(
        pool,
        1,
        '123',
        '111',
        require('../src/utils/encryption').encryptSecret(secret),
    );
    await audit(pool, ctx, 'line.connection.save', 'dorms', 1, {
        channel_id: '111',
        login_channel_id: '222',
        liff_id: '222-test',
        revision: 'v1',
        endpoint: process.env.BASE_URL + '/liff-app.html?dorm_id=1',
        bot: { user_id: bot, basic_id: '@test', name: 'Test' },
    });
    await audit(pool, ctx, 'line.connection.webhook', 'dorms', 1, {
        revision: 'v1',
        endpoint: process.env.BASE_URL + '/api/line/webhook/1',
        active: true,
        success: true,
    });
    await audit(pool, ctx, 'line.connection.paired', 'dorms', 1, { revision: 'v1' });
    const { app } = require('../server');
    await new Promise((resolve) => (server = app.listen(0, '127.0.0.1', resolve)));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const jwt = require('jsonwebtoken');
    const tokens = [1, 2, 3].map((admin_id) => jwt.sign({ admin_id }, process.env.JWT_SECRET));
    async function req(url, body, method, token = tokens[0]) {
        const response = await fetch(origin + url, {
            method: method || (body ? 'POST' : 'GET'),
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: body ? JSON.stringify(body) : undefined,
        });
        return { status: response.status, ...(await response.json()) };
    }
    async function hook(user, type = 'follow', text = '', dorm = 1, bad = false) {
        const payload = JSON.stringify({
            destination: bot,
            events: [{ type, source: { type: 'user', userId: user }, message: { type: 'text', text } }],
        });
        const signature = bad ? 'bad' : crypto.createHmac('sha256', secret).update(payload).digest('base64');
        const response = await fetch(origin + '/api/line/webhook/' + dorm, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Line-Signature': signature },
            body: payload,
        });
        return response.status;
    }
    let x = await req('/api/dormitories/1/rich-menu/install', { kind: 'tenants' }, null, tokens[1]);
    ok(x.status === 403, 'staff cannot install default rich menus');
    x = await req('/api/dormitories/1/rich-menu/install', { kind: 'tenants' }, null, tokens[2]);
    ok(x.status === 403, 'other owner cannot install in this dorm');
    x = await req('/api/dormitories/1/rich-menu/install', { kind: 'tenants' });
    ok(x.status === 200, 'owner installs tenant menus');
    ok(created.length === 2 && uploads.length === 2, 'guest and member image uploaded');
    const guest = created[0].id,
        member = created[1].id;
    ok(defaults.at(-1) === guest, 'only guest is default');
    ok(
        created[0].body.areas[0].action.uri === 'https://liff.line.me/222-test?dorm_id=1',
        'guest uses per-dorm LIFF',
    );
    const areas = created[1].body.areas;
    ok(areas.length === 6, 'member has six areas');
    ok(
        areas[0].action.type === 'message' && areas[0].action.text === 'ติดต่อเจ้าหน้าที่',
        'contact only sends exact text',
    );
    ok(
        areas.every((a) => a.bounds.x + a.bounds.width <= 2500 && a.bounds.y + a.bounds.height <= 1686),
        'areas inside canvas',
    );
    ok(
        areas.reduce((sum, a) => sum + a.bounds.width * a.bounds.height, 0) === 2500 * 1686,
        'member areas cover full canvas',
    );
    ok(
        areas.slice(1).every((a) => new URL(a.action.uri).searchParams.get('dorm_id') === '1'),
        'all LIFF links keep dorm',
    );
    await req('/api/dormitories/1/rich-menu/install', { kind: 'tenants' });
    ok(created.length === 2, 'repeat install reuses unchanged images');
    ok((await hook(newLine)) === 200 && linked.get(newLine) === guest, 'new friend sees guest');
    ok(linked.get(tenantLine) === guest, 'pending applicant sees guest');
    ok((await hook(newLine, 'message', 'ติดต่อเจ้าหน้าที่')) === 200, 'contact text needs no auto-reply');
    ok((await hook(newLine, 'follow', '', 1, true)) === 401, 'forged webhook cannot assign menu');
    x = await req('/api/registrations/1/approve', {});
    ok(x.status === 200, 'approve existing tenant registration');
    ok(linked.get(tenantLine) === member, 'approval immediately links member');
    x = await req('/api/dormitories/1/rich-menu/install', { kind: 'team' });
    ok(x.status === 200 && created.length === 3, 'install one shared owner/staff menu');
    const team = created[2].id;
    ok(
        defaults.every((id) => id === guest),
        'team never becomes default',
    );
    ok(
        created[2].body.areas.length === 1 &&
            new URL(created[2].body.areas[0].action.uri).origin === process.env.BASE_URL,
        'team single button goes to web',
    );
    let code = await req('/api/dormitories/1/line-menu/me', {});
    ok(/^DORM-LINK [a-f0-9]{48}$/.test(code.message), 'owner gets one-time binding challenge');
    const ownerCode = code.message;
    await hook(ownerLine, 'message', ownerCode);
    x = await req('/api/dormitories/1/line-menu/me');
    ok(x.bound && x.applied && linked.get(ownerLine) === team, 'verified chat binds owner to owner menu');
    await hook(newLine, 'message', ownerCode);
    ok(linked.get(newLine) === guest, 'one-time code cannot be replayed by another user');
    code = await req('/api/dormitories/1/line-menu/me', {}, null, tokens[1]);
    await hook(staffLine, 'message', code.message);
    x = await req('/api/dormitories/1/line-menu/me', null, null, tokens[1]);
    ok(
        x.bound && x.applied && linked.get(staffLine) === team,
        'staff self-binds without settings permission',
    );
    x = await req('/api/dormitories/2/line-menu/me', null, null, tokens[1]);
    ok(x.status === 403, 'staff cannot bind another dorm');
    code = await req('/api/dormitories/1/line-menu/me', {});
    const expiredCode = code.message;
    await db.query(
        "UPDATE audit_logs SET new_data=jsonb_set(new_data,'{expires_at}','0') WHERE action='line.richmenu.challenge' AND target_id=1",
    );
    await hook(newLine, 'message', expiredCode);
    ok(linked.get(newLine) === guest, 'expired binding code rejected');
    x = await req('/api/dormitories/1/line-menu/me', null, 'DELETE');
    ok(x.status === 200 && linked.get(ownerLine) === guest, 'owner unlink restores guest');
    code = await req('/api/dormitories/1/line-menu/me', {});
    await hook(tenantLine, 'message', code.message);
    x = await req('/api/dormitories/1/line-menu/me');
    ok(!x.bound && linked.get(tenantLine) === member, 'active tenant cannot accidentally receive owner menu');
    await req('/api/dormitories/1/staff', {
        membership_id: 1,
        is_active: false,
        permissions: { can_manage_repairs: true },
    });
    ok(linked.get(staffLine) === guest, 'suspending staff revokes privileged menu');
    await hook(staffLine, 'message', 'hello');
    ok(linked.get(staffLine) === guest, 'webhook cannot restore suspended staff menu');
    failures = 1;
    await hook(newLine);
    const pending = (
        await pool.query(
            "SELECT new_data FROM audit_logs WHERE action='line.richmenu.sync' AND new_data->>'user_id'=$1 ORDER BY audit_log_id DESC LIMIT 1",
            [newLine],
        )
    ).rows[0].new_data;
    ok(pending.status === 'pending', 'LINE outage queues menu retry');
    await pool.query(
        "UPDATE audit_logs SET new_data=jsonb_set(new_data,'{retry_at}',to_jsonb('2000-01-01T00:00:00Z'::text)) WHERE action='line.richmenu.sync' AND new_data->>'user_id'=$1",
        [newLine],
    );
    await app.locals.services.richMenus.tick();
    ok(linked.get(newLine) === guest, 'retry worker applies menu without tenant resubmission');
    x = await req('/api/dormitories/1/work-counts');
    ok(x.status === 200 && x.counts.registrations === 0, 'registration badge clears after approval');
    await pool.query(
        "INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,issued_at) VALUES(1,'2026-11-01','2026-12-10',3500,'issued',now())",
    );
    await pool.query(
        "INSERT INTO payments(bill_id,method,amount,paid_at,payment_proof_url) VALUES(1,'transfer',3500,now()-interval '1 day','/uploads/test-slip.png')",
    );
    const e = (
        await pool.query(
            "INSERT INTO room_equipment(dorm_id,room_id,equipment_name,category_name) VALUES(1,1,'Light','Electric') RETURNING room_equipment_id",
        )
    ).rows[0];
    await pool.query(
        "INSERT INTO issues(tenant_id,tenancy_id,room_id,category,description,image_url,room_equipment_id) VALUES(1,1,1,'equipment','Broken','/uploads/test-before.png',$1)",
        [e.room_equipment_id],
    );
    x = await req('/api/dormitories/1/work-counts');
    ok(x.counts.payments === 1 && x.counts.repairs === 1, 'payment and repair badges count pending work');
    x = await req('/api/dormitories/2/work-counts', null, null, tokens[2]);
    ok(x.status === 200 && Object.values(x.counts).every((n) => n === 0), 'counts isolated by dorm');
    await req('/api/dormitories/1/staff', {
        membership_id: 1,
        is_active: true,
        permissions: { can_manage_repairs: true },
    });
    x = await req('/api/dormitories/1/work-counts', null, null, tokens[1]);
    ok(x.counts.repairs === 1 && x.counts.payments === 0, 'staff sees counts only for permitted work');
    x = await req('/api/dormitories/1/activity?module=tenants');
    ok(
        x.status === 200 && x.activities.some((a) => a.actor_name === 'Owner'),
        'history identifies actor of registration approval',
    );
    ok(
        !JSON.stringify(x).includes(secret) && !JSON.stringify(x).includes('hash'),
        'history never exposes credentials',
    );
    x = await req('/api/dormitories/1/activity?module=payments', null, null, tokens[1]);
    ok(x.status === 403, 'staff cannot read another module history');
    x = await req('/api/dormitories/1/activity?module=repairs', null, null, tokens[2]);
    ok(x.status === 403, 'another dorm cannot read history');
    const tables = (
        await pool.query(
            "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'",
        )
    ).rows[0].n;
    ok(tables === 33, 'schema stays exactly 33 tables');
    // A failed image upload must not replace the working default or publish partial state.
    const defaultBefore = defaults.at(-1);
    const configBefore = (await req('/api/dormitories/1/rich-menu')).tenants;
    await pool.query(
        "UPDATE audit_logs SET new_data=jsonb_set(new_data,'{fingerprint}',to_jsonb('changed'::text)) WHERE action='line.richmenu.install.tenants'",
    );
    uploadFails = true;
    x = await req('/api/dormitories/1/rich-menu/install', { kind: 'tenants' });
    ok(x.status === 502 && defaults.at(-1) === defaultBefore, 'failed upload preserves working default');
    ok(
        deleted.some((url) => url.endsWith('/richmenu-4')),
        'failed new menu is cleaned up',
    );
    x = await req('/api/dormitories/1/rich-menu');
    ok(
        x.tenants.ids.guest === configBefore.ids.guest && x.tenants.ids.member === configBefore.ids.member,
        'partial install never replaces saved menu IDs',
    );
    uploadFails = false;
    x = await req('/api/tenancies/1/checkout', {});
    ok(x.status === 200 && linked.get(tenantLine) === guest, 'checkout immediately returns tenant to guest');
    x = await req('/api/dormitories/1/activity');
    ok(
        x.activities.every((row) => row.actor_name && row.created_at && row.summary),
        'history rows include actor, time, and action',
    );
    uploadFails = true;
    process.env.BASE_URL = 'https://new-origin.example';
    // Revision mismatch is visible locally; no accidental network install until connection rechecked.
    x = await req('/api/dormitories/1/rich-menu');
    ok(!x.ready && !x.tenants, 'domain change invalidates old installation status');
    console.log(
        JSON.stringify({ passed: checks, tables, created_menus: created.length, real_LINE_requests: 0 }),
    );
})()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (server) await new Promise((resolve) => server.close(resolve));
        await db.close();
        process.exit(process.exitCode || 0);
    });
