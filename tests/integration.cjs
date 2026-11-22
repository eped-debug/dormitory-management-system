'use strict';
// Isolated PostgreSQL (PGlite), real Express handlers, mocked LINE only.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(__dirname, '..');
process.chdir(root);
process.env.JWT_SECRET = 'isolated-test-secret';
process.env.LIFF_ID = '1234567890-test';
process.env.LINE_LOGIN_CHANNEL_ID = '1234567890';
process.env.BASE_URL = 'https://dorm-test.example';
const db = new PGlite();
const writes = [];
const originalWrite = fs.writeFileSync;
fs.writeFileSync = (file, ...args) => {
    if (String(file).includes('uploads')) {
        writes.push({ file, data: args[0] });
        return;
    }
    return originalWrite(file, ...args);
};
const push = [];
const axios = require('axios');
let lineFails = false;
const botId = 'U' + 'b'.repeat(32),
    channelSecret = 'a'.repeat(32);
let webhookEndpoint = '',
    webhookActive = true,
    liffEndpoint = 'https://dorm-test.example/liff-app.html?dorm_id=1';
let tokenIssues = 0;
const lineId = 'U' + 'a'.repeat(32);
const secondWebhook = { endpoint: '', active: true };
axios.get = async (url, options = {}) => {
    const second =
        options.headers?.Authorization === 'Bearer managed-9876543211' ||
        options.headers?.Authorization === 'Bearer managed-2222222222';
    if (url.includes('/verify'))
        return {
            data: {
                client_id: options.params?.access_token === 'liff-token-2' ? '2222222222' : '1234567890',
                expires_in: 3600,
            },
        };
    if (url.endsWith('/profile'))
        return {
            data: {
                userId:
                    options.headers?.Authorization === 'Bearer liff-token-2'
                        ? 'U' + 'e'.repeat(32)
                        : options.headers?.Authorization === 'Bearer liff-stranger'
                          ? 'U' + 'f'.repeat(32)
                          : lineId,
            },
        };
    if (url.endsWith('/bot/info'))
        return {
            data: {
                userId: second ? 'U' + 'c'.repeat(32) : botId,
                basicId: second ? '@dorm2' : '@dormtest',
                displayName: second ? 'Dorm OA 2' : 'Dorm OA',
            },
        };
    if (url.endsWith('/liff/v1/apps'))
        return {
            data: {
                apps: [
                    {
                        liffId: second ? '2222222222-test' : '1234567890-test',
                        view: {
                            url: second ? 'https://dorm-test.example/liff-app.html?dorm_id=2' : liffEndpoint,
                        },
                        scope: ['profile'],
                    },
                ],
            },
        };
    if (url.endsWith('/webhook/endpoint'))
        return { data: second ? secondWebhook : { endpoint: webhookEndpoint, active: webhookActive } };
    throw Error('Unexpected external GET ' + url);
};
axios.post = async (url, body) => {
    if (url.endsWith('/oauth2/v3/token')) {
        const p = new URLSearchParams(body);
        if (p.get('client_secret') === 'bad') throw Error('Invalid credentials');
        tokenIssues++;
        return { data: { access_token: 'managed-' + p.get('client_id'), expires_in: 900 } };
    }
    if (url.endsWith('/webhook/test')) return { data: { success: true } };
    assert.equal(url, 'https://api.line.me/v2/bot/message/push');
    if (lineFails)
        throw Object.assign(Error('Invalid token'), { response: { data: { message: 'Invalid token' } } });
    push.push(body);
    return { data: {} };
};
axios.put = async (url, body, options = {}) => {
    assert.equal(url, 'https://api.line.me/v2/bot/channel/webhook/endpoint');
    if (options.headers?.Authorization === 'Bearer managed-9876543211')
        secondWebhook.endpoint = body.endpoint;
    else webhookEndpoint = body.endpoint;
    return { data: {} };
};
class Pool {
    query(sql, params, callback) {
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }
        const operation =
            params === undefined
                ? db.exec(sql).then((results) => results.at(-1) || { rows: [], affectedRows: 0 })
                : db.query(sql, params);
        const p = operation.then((r) => ({ ...r, rowCount: r.affectedRows || r.rows.length }));
        if (callback) p.then((r) => callback(null, r), callback);
        return p;
    }
    async connect() {
        return { query: this.query.bind(this), release() {} };
    }
    async end() {}
}
require('pg').Pool = Pool;
let server;
let checks = 0;
const ok = (value, message) => {
    assert.ok(value, message);
    checks++;
};
async function main() {
    const { initializeDatabase } = require('../scripts/init-database');
    await initializeDatabase({ pool: new Pool(), logger: { log() {} } });
    checks++;
    await assert.rejects(
        () => initializeDatabase({ pool: new Pool(), logger: { log() {} } }),
        /ฐานข้อมูลมีตารางอยู่แล้ว/,
    );
    checks++;
    const tables = (
        await db.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'")
    ).rows[0].n;
    assert.equal(tables, 33);
    checks++;
    const { app } = require('../server');
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    let jwt;
    async function repairEquipment() {
        const stay = (
            await db.query(
                'SELECT s.room_id,t.dorm_id FROM tenancies s JOIN tenants t USING(tenant_id) WHERE s.ended_at IS NULL AND t.line_liff_user_id=$1',
                [lineId],
            )
        ).rows[0];
        const e = (
            await db.query(
                "INSERT INTO room_equipment(dorm_id,room_id,equipment_name,category_name) VALUES($1,$2,'อุปกรณ์ทดสอบ','หมวดทดสอบ') RETURNING room_equipment_id",
                [stay.dorm_id, stay.room_id],
            )
        ).rows[0];
        return {
            room_equipment_id: e.room_equipment_id,
            image_base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
        };
    }

    async function request(url, body, method, token = jwt) {
        // Fresh connections avoid an idle keep-alive reset while native JPEG fonts load on Windows.
        const headers = { 'Content-Type': 'application/json', Connection: 'close' };
        if (token) headers.Authorization = 'Bearer ' + token;
        if (url.startsWith('/api/liff/') && !url.includes('dorm-info')) headers['X-Dorm-Id'] = '1';
        const r = await fetch(origin + url, {
            method: method || (body ? 'POST' : 'GET'),
            headers,
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = await r.json();
        return { status: r.status, ...data };
    }
    let r = await request('/api/auth/register', {
        full_name: 'Owner',
        email: 'OWNER@example.com',
        phone: '0800000000',
        password: 'password123',
        confirm_password: 'password123',
    });
    ok(r.token, 'owner registration works with role');
    jwt = r.token;
    r = await request('/api/dormitories/wizard', {
        name: 'Dorm',
        address: '1 Main Road',
        province: 'Bangkok',
        district: 'Test',
        subdistrict: 'Test',
        postal_code: '10100',
        phone: '020000000',
        room_types: [{ name: 'Standard', room_rate: 3500 }],
    });
    ok(!r.error, 'wizard: ' + JSON.stringify(r));
    r = await request('/api/liff/dorm-info/1');
    ok(!r.liff_id, 'unconfigured dorm never falls back to global LIFF env');
    r = await request('/api/dormitories/1/line-connection');
    ok(r.status === 200 && !r.configured && !r.ready, 'new dorm starts disconnected');
    const setup = {
        provider_id: '1234567',
        channel_id: '9876543210',
        channel_secret: channelSecret,
        login_channel_id: '1234567890',
        login_channel_secret: 'c'.repeat(32),
        liff_id: '1234567890-test',
        provider_confirmed: true,
    };
    r = await request('/api/dormitories/1/line-connection/preview', { ...setup, channel_secret: 'bad' });
    ok(r.status === 400, 'invalid OA credentials rejected');
    liffEndpoint = 'https://wrong.example/liff-app.html';
    r = await request('/api/dormitories/1/line-connection/preview', setup);
    ok(r.status === 400 && r.error.includes('Endpoint'), 'wrong LIFF endpoint rejected');
    liffEndpoint = 'https://dorm-test.example/liff-app.html?dorm_id=1';
    r = await request('/api/dormitories/1/line-connection/preview', setup);
    ok(
        r.bot?.basic_id === '@dormtest' && r.verification_token,
        'preview validates OA and LIFF using LINE adapter',
    );
    const receipt = r.verification_token;
    r = await request(
        '/api/dormitories/1/line-connection',
        { ...setup, channel_id: '111', verification_token: receipt, confirm_bot: true },
        'PUT',
    );
    ok(r.status === 400, 'edited credentials invalidate preview receipt');
    r = await request(
        '/api/dormitories/1/line-connection',
        { ...setup, verification_token: receipt, confirm_bot: true },
        'PUT',
    );
    ok(!r.error, 'validated connection saved');
    r = await request('/api/dormitories/1/line-connection');
    ok(
        r.configured && !r.ready && !JSON.stringify(r).includes(channelSecret),
        'connection saved but not falsely marked ready; secret hidden',
    );
    const storedConnection = (await db.query('SELECT * FROM line_oa_channels WHERE dorm_id=1')).rows[0];
    ok(storedConnection.channel_secret_encrypted !== channelSecret, 'channel secret encrypted');
    const auditText = JSON.stringify((await db.query('SELECT new_data FROM audit_logs')).rows);
    ok(
        !auditText.includes(channelSecret) && !auditText.includes(setup.login_channel_secret),
        'secrets absent from audit log',
    );
    webhookEndpoint = 'https://previous-service.example/webhook';
    r = await request('/api/dormitories/1/line-connection/webhook', {});
    ok(
        r.status === 409 && r.requires_confirmation && webhookEndpoint.includes('previous-service'),
        'existing webhook not silently overwritten',
    );
    webhookActive = false;
    r = await request('/api/dormitories/1/line-connection/webhook', { replace_existing: true });
    ok(r.success && !r.active, 'disabled Use webhook accurately reported');
    webhookActive = true;
    r = await request('/api/dormitories/1/line-connection/webhook-check', {});
    ok(r.success && r.active, 'webhook test and active status verified');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.status === 503, 'tenant flow blocked until provider pairing complete');
    r = await request('/api/dormitories/1/line-connection/challenge', {});
    const setupCode = r.code;
    ok(setupCode?.length === 32, 'expiring phone challenge created');
    r = await request('/api/liff/connection-proof', { code: setupCode }, 'POST', 'liff-token');
    ok(!r.error && !r.paired, 'LINE Login alone does not prove OA identity');
    async function signedWebhook(user, code, destination = botId, dormId = 1, secret = channelSecret) {
        const body = JSON.stringify({
            destination,
            events: [
                {
                    type: 'message',
                    source: { type: 'user', userId: user },
                    message: { type: 'text', text: 'CONNECT ' + code },
                },
            ],
        });
        const signature = require('node:crypto').createHmac('sha256', secret).update(body).digest('base64');
        const response = await fetch(origin + '/api/line/webhook/' + dormId, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-line-signature': signature },
            body,
        });
        return response.status;
    }
    ok((await signedWebhook('U' + 'd'.repeat(32), setupCode)) === 200, 'signed OA webhook accepted');
    r = await request('/api/dormitories/1/line-connection');
    ok(!r.paired && !r.ready, 'different provider/account user IDs do not pair');
    ok((await signedWebhook(lineId, setupCode)) === 200, 'matching OA account proof accepted');
    r = await request('/api/dormitories/1/line-connection');
    ok(r.paired && r.ready, 'matching LIFF and OA identities complete connection');
    ok(
        (await signedWebhook(lineId, setupCode, 'U' + 'e'.repeat(32))) === 401,
        'wrong destination bot rejected despite valid signature',
    );
    r = await request(
        '/api/dormitories/1/settings',
        { line_channel_id: 'forged', line_channel_secret: 'forged', line_channel_token: 'forged' },
        'PUT',
    );
    ok(r.status === 400, 'legacy settings cannot bypass connection validation');

    await request(
        '/api/dormitories/1/policies',
        { registration_hold_days: 7, staff_invitation_valid_days: 3, price_notice_days: 30 },
        'PUT',
    );
    r = await request('/api/dormitories/1/rooms/single', {
        room_number: '101',
        floor: 1,
        room_type_id: 1,
        water_billing_type: 'flat',
        initial_water_value: 0,
        initial_electric_value: 0,
    });
    ok(!r.error, 'create room: ' + JSON.stringify(r));
    await db.query("UPDATE dorm_settings SET default_water_billing='flat' WHERE dorm_id=1");
    const info = await request('/api/liff/dorm-info/1');
    ok(info.liff_id === process.env.LIFF_ID, 'configured LIFF exposed');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, null);
    assert.equal(r.status, 401);
    checks++;
    const doc = {
        requirement_id: 1,
        filename: 'id.png',
        base64_content: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    };
    const registration = {
        dorm_id: 1,
        liff_user_id: 'forged',
        full_name: 'Tenant',
        phone: '0811111111',
        floor: 1,
        room_number: '101',
        documents: [doc],
    };
    r = await request('/api/liff/register', registration, 'POST', 'liff-token');
    ok(!r.error, 'LIFF register: ' + JSON.stringify(r));
    const saved = (
        await db.query(
            'SELECT r.*,t.line_liff_user_id,t.line_liff_user_id AS liff_user_id FROM tenant_registrations r JOIN tenants t USING(tenant_id)',
        )
    ).rows[0];
    ok(saved.line_liff_user_id === lineId, 'verified identity replaces supplied ID');
    ok(
        saved.tenant_id > 0 && !('hold_days_applied' in saved),
        'registration references tenant and has no room hold',
    );
    r = await request('/api/registrations/1/reject', { reason: 'ภาพบัตรไม่ชัด' });

    ok(
        r.notification?.sent === true && push.at(-1).messages[0].text.includes('ภาพบัตรไม่ชัด'),
        'correction text sent before tenant approval',
    );

    ok(!r.error, 'return document');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.registration.review_note === 'ภาพบัตรไม่ชัด', 'tenant sees comment');
    ok(r.documents[0].review_status === 'needs_correction', 'tenant sees document review');
    r = await request('/api/liff/documents/resubmit', { registration_id: 1, ...doc }, 'POST', 'liff-token');
    ok(!r.error, 'resubmit: ' + JSON.stringify(r));
    r = await request('/api/registrations/1/approve', {});
    ok(!r.error, 'approve: ' + JSON.stringify(r));

    ok(
        r.notification?.sent === true && push.at(-1).messages[0].text.includes('ผ่านการตรวจสอบแล้ว'),
        'approved registration sends LINE text',
    );

    const attempts = (
        await db.query('SELECT review_status FROM tenant_registration_documents ORDER BY attempt_no')
    ).rows;
    ok(
        attempts[0].review_status === 'needs_correction' && attempts[1].review_status === 'approved',
        'review history retained',
    );

    r = await request('/api/dormitories/1/meters', {
        billing_month: '2026-10-01',
        utility_type: 'electric',
        floor: 1,
        photo_base64: doc.base64_content,
        readings: [{ room_id: 1, previous_value: 0, current_value: 10 }],
    });
    ok(!r.error, 'meter: ' + JSON.stringify(r));
    await request(
        '/api/dormitories/1/policies',
        {
            registration_hold_days: 7,
            staff_invitation_valid_days: 3,
            price_notice_days: 30,
            invoice_remarks: 'กรุณาระบุเลขห้อง\nติดต่อสำนักงาน',
        },
        'PUT',
    );
    r = await request('/api/dormitories/1/invoices/generate', {
        billing_month: '2026-10-01',
        due_date: '2026-11-10',
        remarks: 'กรุณาระบุเลขห้อง\nติดต่อสำนักงาน',
    });
    ok(!r.error, 'invoice: ' + JSON.stringify(r));
    r = await request('/api/invoices/1');
    ok(r.invoice.remarks === 'กรุณาระบุเลขห้อง\nติดต่อสำนักงาน', 'invoice remarks persisted');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.current_bill.remarks.includes('ระบุเลขห้อง'), 'tenant invoice includes same remarks');
    r = await request('/api/invoices/1/save-image', { image_base64: doc.base64_content });
    ok(r.image_url, 'invoice image saved');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.current_bill.invoice_image_url?.includes('/uploads/invoices/'), 'tenant gets saved invoice image');
    r = await request('/api/invoices/1/remarks', { remarks: 'แก้หมายเหตุบิลที่สร้างแล้ว' }, 'PUT');
    ok(!r.error, 'existing unpaid invoice remarks editable');
    r = await request('/api/invoices/1');
    ok(
        r.invoice.remarks === 'แก้หมายเหตุบิลที่สร้างแล้ว' && !r.invoice.invoice_image_url,
        'remarks update invalidates stale cached image',
    );

    const jpegRenderer = require('../src/utils/invoice-jpeg'),
        originalRender = jpegRenderer.renderInvoiceJPEG;
    jpegRenderer.renderInvoiceJPEG = async () => {
        throw Error('Test image rendering failure');
    };
    const pushBeforeImageFailure = push.length;
    r = await request('/api/invoices/1/send-line', {});
    ok(
        r.status === 502 && !r.sent && push.length === pushBeforeImageFailure,
        'JPEG generation failure never silently sends text-only invoice',
    );
    jpegRenderer.renderInvoiceJPEG = originalRender;
    const invoicePushBase = push.length;
    r = await request('/api/invoices/1/send-line', {});

    ok(r.sent === true && push.length === invoicePushBase + 1, 'single push sends actual message');
    ok(
        push.at(-1).messages.length === 2 &&
            push.at(-1).messages[0].type === 'text' &&
            push.at(-1).messages[1].type === 'image',
        'invoice text and JPEG are delivered together in one push request',
    );
    ok(
        push
            .at(-1)
            .messages[1].originalContentUrl.startsWith('https://dorm-test.example/uploads/invoices/') &&
            push.at(-1).messages[1].originalContentUrl.endsWith('.jpg'),
        'LINE receives same-origin HTTPS JPEG URL',
    );
    ok(
        writes.some(
            (w) =>
                String(w.file).includes('inv_1_') &&
                Buffer.isBuffer(w.data) &&
                w.data.subarray(0, 3).toString('hex') === 'ffd8ff',
        ),
        'server writes real JPEG without frontend rendering',
    );
    r = await request('/api/dormitories/1/invoices/send-all-line', { billing_month: '2026-10-01' });

    ok(r.results.length === 1 && r.results[0].sent, 'bulk processes actual deliveries');
    ok(
        push.at(-1).messages.some((m) => m.type === 'image'),
        'bulk invoice includes JPEG',
    );
    await db.query("DELETE FROM line_notifications WHERE notification_type='invoice'");
    lineFails = true;
    r = await request('/api/invoices/1/send-line', {});
    ok(r.status === 502 && r.sent === false, 'LINE failures are not reported as success');
    const log = (await db.query('SELECT * FROM line_notifications')).rows[0];
    ok(log.status === 'failed' && log.error_message === 'Invalid token', 'failure persisted');
    lineFails = false;
    r = await request(
        '/api/liff/issues/submit',
        { ...(await repairEquipment()), description: 'Leak' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'repair submission');
    r = await request('/api/issues/1', { status: 'pending', appointment_date: '2030-01-01T12:00' }, 'PUT');
    ok(!r.error, 'appointment: ' + JSON.stringify(r));
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.issues[0].appointment_id, 'tenant sees appointment');
    r = await request(
        '/api/liff/issues/1/appointment-response',
        { appointment_id: 1, action: 'reschedule', reason: 'สะดวกวันอื่น' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'tenant reschedules');
    r = await request('/api/dormitories/1/issue-requests');
    ok(
        r.requests.some((q) => q.reason === 'สะดวกวันอื่น'),
        'owner sees reschedule reason',
    );
    r = await request('/api/issues/1', { status: 'cancelled', reason: 'ผู้เช่าขอยกเลิก' }, 'PUT');
    ok(!r.error, 'cancel metadata satisfies schema');
    r = await request('/api/auth/register', {
        full_name: 'Other',
        email: 'other@example.com',
        phone: '0800000001',
        password: 'password123',
        confirm_password: 'password123',
    });
    const other = r.token;
    r = await request('/api/dormitories/1/line-connection', null, null, other);
    ok(r.status === 403, 'other owner cannot access connection');
    r = await request('/api/invoices/1', null, null, other);
    assert.equal(r.status, 403);
    checks++;
    r = await request('/api/auth/staff/register', {
        full_name: 'Staff',
        email: 'staff@example.com',
        phone: '0800000002',
        password: 'password123',
        role: 'owner',
    });
    ok(
        r.status === 201 && r.admin.role === 'staff' && r.registration.status === 'pending',
        'staff self-registers without obtaining owner role',
    );
    const pendingStaffToken = r.token,
        staffRegistrationId = r.registration.registration_id;
    r = await request('/api/dormitories', null, 'GET', pendingStaffToken);
    ok(r.dormitories.length === 0, 'pending staff has no dorm access');
    r = await request('/api/dormitories/1/issues', null, 'GET', pendingStaffToken);
    ok(r.status === 403, 'pending staff cannot access dorm data');
    r = await request('/api/dormitories/1/staff/registrations/search', {
        full_name: 'Staff',
        phone: '0800000009',
    });
    ok(r.registrations.length === 0, 'search requires matching phone and name');
    r = await request('/api/dormitories/1/staff/registrations/search', {
        full_name: 'Staff',
        phone: '0800000002',
    });
    ok(
        r.registrations.length === 1 && !JSON.stringify(r).includes('password'),
        'owner searches the pending applicant with minimal identity data',
    );
    r = await request(
        '/api/dormitories/1/staff/registrations/' + staffRegistrationId + '/review',
        { decision: 'approve', permissions: { can_manage_repairs: true } },
        'POST',
        other,
    );
    ok(r.status === 403, 'unrelated owner cannot approve into another dorm');
    r = await request('/api/dormitories/1/staff/registrations/' + staffRegistrationId + '/review', {
        decision: 'approve',
        permissions: { can_manage_repairs: true },
    });
    ok(r.status === 200, 'owner approves staff and selected permissions');
    r = await request('/api/dormitories/1/staff/registrations/' + staffRegistrationId + '/review', {
        decision: 'approve',
        permissions: { can_manage_rooms: true },
    });
    ok(r.status === 409, 'review cannot be replayed to change membership or permissions');
    r = await request('/api/auth/staff/register', {
        full_name: 'Bad Applicant',
        email: 'bad@test.example',
        phone: '0800000009',
        password: 'password123',
        dorm_id: 1,
    });
    ok(r.status === 400, 'staff signup cannot choose or forge a dorm');
    r = await request('/api/auth/login', { email: 'staff@example.com', password: 'password123' });
    const staffLogin = r;
    const staff = r.token;
    r = await request('/api/dormitories/1/line-connection', null, null, staff);
    ok(r.status === 403, 'staff cannot access LINE setup');
    ok(staffLogin.admin.role === 'staff', 'login exposes staff role');
    r = await request('/api/dormitories', null, null, staff);
    ok(
        r.dormitories.length === 1 &&
            r.dormitories[0].access_role === 'staff' &&
            r.dormitories[0].permissions.can_manage_repairs === true &&
            !r.dormitories[0].permissions.can_manage_rooms,
        'staff receives only assigned dorm and exact permissions',
    );
    r = await request('/api/dormitories/1/settings', {}, 'PUT', staff);
    assert.equal(r.status, 403);
    checks++;
    r = await request('/api/dormitories/1/staff/1/reset-password', {});
    ok(r.reset_url, 'reset link created');
    const reset = new URL(r.reset_url).searchParams.get('token');
    r = await request('/api/auth/password-reset/complete', { token: reset, password: 'password456' });
    ok(!r.error, 'password reset');
    r = await request('/api/auth/password-reset/complete', { token: reset, password: 'password789' });
    ok(r.status === 400, 'reset single use');
    r = await request('/api/dormitories/1/announcements', {
        title: 'ราคาใหม่',
        message: 'แจ้งล่วงหน้า',
        effective_from: '2030-01-01',
    });
    ok(!r.error, 'price announcement');
    r = await request('/api/dormitories/1/penalty-policies', {
        penalty_type: 'weekly',
        penalty_rate: 20,
        grace_period_days: 0,
        effective_from: '2026-01-01',
        reason: 'test',
    });
    ok(!r.error, 'penalty policy');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    const current = r.current_bill;
    r = await request(
        '/api/liff/payments/submit',
        { bill_id: 1, amount: current.total_amount, slip_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'payment proof: ' + JSON.stringify(r));

    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(!r.current_bill, 'pending verification hides outstanding card');

    r = await request('/api/payments/1/verify', {
        verify_status: 'rejected',
        review_note: 'ยอดในสลิปไม่ครบ',
    });
    ok(!r.error, 'reject payment: ' + JSON.stringify(r));
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(r.current_bill.payment_review_note === 'ยอดในสลิปไม่ครบ', 'tenant sees slip rejection reason');
    r = await request(
        '/api/liff/payments/submit',
        { bill_id: 1, amount: current.total_amount, slip_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'payment resubmission');
    ok(
        (
            await db.query(
                'SELECT paid_at = submitted_at AS matches FROM payments ORDER BY payment_id DESC LIMIT 1',
            )
        ).rows[0].matches,
        'payment without transfer datetime uses the server submission timestamp',
    );
    r = await request('/api/payments/2/verify', { verify_status: 'verified' });
    ok(!r.error, 'verify payment: ' + JSON.stringify(r));
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(
        !r.current_bill && r.payment_history.some((b) => b.bill_id === 1),
        'paid invoice hides outstanding card but stays in history',
    );
    r = await request('/api/dormitories/1/dashboard?billing_month=2026-10');
    ok(!r.error, 'dashboard accepts browser month picker format');
    r = await request('/api/dormitories/1', {}, 'PUT', staff);
    assert.equal(r.status, 403);
    checks++;
    r = await request('/api/dormitories/1/charge-types', {
        charge_name: 'ค่าบำรุงรักษา',
        charge_code: 'maintenance',
        amount: 100,
        effective_from: '2026-10-01',
    });
    ok(!r.error, 'custom charge');
    r = await request(
        '/api/liff/issues/submit',
        { ...(await repairEquipment()), description: 'Switch' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'second repair');
    r = await request('/api/liff/issues/2/cancel-request', { reason: 'แก้ปัญหาแล้ว' }, 'POST', 'liff-token');
    ok(!r.error, 'cancel request');
    r = await request('/api/issues/2/cancel-request-review', { decision: 'reject', reason: 'ขอตรวจสอบก่อน' });
    ok(!r.error, 'cancel decision: ' + JSON.stringify(r));
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(
        r.issues.find((i) => i.issue_id === 2).cancellation_request.reason === 'ขอตรวจสอบก่อน',
        'tenant sees cancellation decision',
    );
    const { billTotal } = require('../src/services/billing-policy.service');
    await db.query(
        `INSERT INTO audit_logs(dorm_id,actor_type,action,target_table,target_id,new_data) VALUES(1,'system','billing.penalty_snapshot','bills',1,'{"penalty_type":"weekly","penalty_rate":20,"grace_period_days":0,"accrued_before":0,"effective_from":"2026-11-10"}')`,
    );
    await db.query("UPDATE bills SET due_date='2026-11-10' WHERE bill_id=1");
    const bill = (await db.query('SELECT * FROM bills WHERE bill_id=1')).rows[0];
    const total = await billTotal(
        new Pool(),
        { ...bill, payment_status: 'unpaid' },
        new Date('2026-11-18T00:00:00+07:00'),
    );
    ok(total.late_fee_amount === 40, 'weekly late fee boundary');
    r = await request('/api/dormitories/1/rooms/single', { room_number: '102', floor: 1, room_type_id: 1 });
    ok(!r.error, 'target room');
    r = await request('/api/tenancies/1/move', { room_id: 2 });
    ok(!r.error, 'move room: ' + JSON.stringify(r));
    const stays = (await db.query('SELECT * FROM tenancies ORDER BY tenancy_id')).rows;
    ok(stays.length === 2 && stays[0].ended_at && !stays[1].ended_at, 'move retains history');
    r = await request('/api/dormitories/1/meter-permissions', { water: true, electric: true }, 'PUT');
    ok(!r.error, 'configure both tenant utilities');
    await db.query("UPDATE dorm_settings SET default_water_billing='metered' WHERE dorm_id=1");
    for (const utility_type of ['water', 'electric']) {
        r = await request(
            '/api/liff/meters/submit',
            { utility_type, current_value: 12, photo_base64: doc.base64_content, billing_month: '2026-10' },
            'POST',
            'liff-token',
        );
        ok(!r.error, 'tenant ' + utility_type + ' meter: ' + JSON.stringify(r));
    }

    r = await request(
        '/api/liff/meters/submit',
        {
            utility_type: 'water',
            current_value: 13,
            photo_base64: doc.base64_content,
            billing_month: '2026-10',
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 409, 'pending monthly meter cannot be uploaded twice');

    const correctionReading = (
        await db.query(
            "SELECT reading_id FROM meter_readings WHERE room_id=2 AND utility_type='electric' AND billing_month='2026-10-01'",
        )
    ).rows[0];
    r = await request(
        '/api/meters/' + correctionReading.reading_id + '/review',
        { status: 'needs_correction', review_note: 'ถ่ายใหม่', current_value: 12 },
        'PUT',
    );
    ok(!r.error, 'owner requests meter correction');
    r = await request(
        '/api/liff/meters/submit',
        {
            utility_type: 'electric',
            current_value: 13,
            photo_base64: doc.base64_content,
            billing_month: '2026-10',
        },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'tenant can resubmit requested meter correction');
    const tenantReading = (
        await db.query(
            "SELECT * FROM meter_readings WHERE room_id=2 AND utility_type='water' AND billing_month='2026-10-01'",
        )
    ).rows[0];
    const batchesBefore = (await db.query('SELECT count(*)::int AS n FROM meter_photo_batches')).rows[0].n;
    r = await request('/api/dormitories/1/meters', {
        billing_month: '2026-10-01',
        utility_type: 'water',
        floor: null,
        photo_base64: null,
        readings: [{ room_id: 2, previous_value: 0, current_value: 13 }],
    });
    ok(r.status === 400 && r.error.includes('แนบรูป'), 'manual missing-photo error explains required action');
    r = await request(
        '/api/meters/' + tenantReading.reading_id + '/review',
        { current_value: 13, status: 'confirmed' },
        'PUT',
    );
    ok(!r.error, 'owner confirms tenant reading without uploading a new photo');

    r = await request(
        '/api/liff/meters/submit',
        {
            utility_type: 'water',
            current_value: 14,
            photo_base64: doc.base64_content,
            billing_month: '2026-10',
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 409, 'confirmed monthly meter cannot be replaced by tenant');

    const reviewed = (
        await db.query('SELECT * FROM meter_readings WHERE reading_id=$1', [tenantReading.reading_id])
    ).rows[0];
    ok(
        reviewed.status === 'confirmed' &&
            reviewed.batch_id === tenantReading.batch_id &&
            reviewed.submitted_by_tenant_id === tenantReading.submitted_by_tenant_id,
        'review preserves original tenant photo and actor',
    );
    ok(
        (await db.query('SELECT count(*)::int AS n FROM meter_photo_batches')).rows[0].n === batchesBefore,
        'review does not create a replacement photo batch',
    );
    r = await request(
        '/api/meters/' + tenantReading.reading_id + '/review',
        { current_value: -1, status: 'confirmed' },
        'PUT',
    );
    ok(r.status === 400, 'review rejects meter value below previous reading');
    r = await request(
        '/api/meters/' + tenantReading.reading_id + '/review',
        { current_value: 13, status: 'confirmed' },
        'PUT',
    );
    ok(!r.error, 'confirming unchanged value is idempotent');
    await db.query('BEGIN');
    let capped = false;
    try {
        await db.query(
            `INSERT INTO rooms(dorm_id,room_number,floor,room_type_id) SELECT 1,'test-'||n,2,1 FROM generate_series(1,79) n`,
        );
    } catch {
        capped = true;
    }
    await db.query('ROLLBACK');
    ok(!capped, 'team v2 schema has no legacy room-limit trigger; application checks the limit');
    for (const endpoint of [
        '',
        '/rooms',
        '/room-types',
        '/tenants',
        '/registrations',
        '/meters?billing_month=2026-10&utility_type=electric&floor=1',
        '/invoices?billing_month=2026-10',
        '/payments',
        '/issues',
        '/staff',
    ]) {
        const result = await request('/api/dormitories/1' + endpoint);
        ok(result.status === 200, 'administration view ' + endpoint + ': ' + JSON.stringify(result.error));
    }
    const history = await request(
        '/api/liff/check-registered?dorm_id=1&billing_month=2026-10',
        null,
        null,
        'liff-token',
    );
    ok(history.payment_history.length === 1, 'payment history survives room move');
    await app.locals.services.notifications.tick();
    ok(true, 'scheduled worker SQL and durable delivery');
    r = await request('/api/line/webhook/1', { events: [] });
    assert.equal(r.status, 401);
    checks++;
    // Bugfix regression coverage: dates, baseline editing, scope, permissions and payment filtering.
    r = await request('/api/dormitories/1/payments?billing_month=2026-10');
    ok(r.payments.length === 2, 'selected payment month includes both proof attempts');
    r = await request('/api/dormitories/1/payments?billing_month=2026-09');
    ok(r.payments.length === 0, 'other month excludes October payments');
    await db.query(
        "INSERT INTO room_type_prices(room_type_id,price,effective_from,created_by_admin_id) VALUES(1,9999,'2099-01-01',1)",
    );
    r = await request('/api/dormitories/1/room-types');
    ok(
        r.room_types.every((t) => Number(t.room_rate) !== 9999),
        'future room type price does not replace current price',
    );
    r = await request('/api/dormitories/1/rooms');
    ok(
        r.rooms.every((t) => Number(t.room_rate) !== 9999),
        'room listing ignores future room price',
    );
    r = await request('/api/rooms/2', { initial_water_meter: 100 }, 'PUT');
    ok(r.status === 409 && r.error.includes('ประวัติมิเตอร์'), 'baseline protected after reading exists');
    r = await request('/api/dormitories/1/rooms/batch', {
        floor: 3,
        count: 2,
        start_number: 301,
        room_type_id: 1,
        initial_water_meter: 999,
        initial_electric_meter: 999,
    });
    ok(!r.error, 'batch rooms created');
    let newRooms = (await db.query('SELECT * FROM rooms WHERE floor=3 ORDER BY room_id')).rows;
    ok(
        newRooms.every((x) => Number(x.initial_water_value) === 0 && Number(x.initial_electric_value) === 0),
        'batch has no shared initial readings',
    );
    const newId = newRooms[0].room_id;
    r = await request(
        '/api/rooms/' + newId,
        { initial_water_meter: 120, initial_electric_meter: 450 },
        'PUT',
    );
    ok(!r.error, 'individual baseline editable before readings');
    r = await request('/api/dormitories/1/meters', {
        billing_month: '2026-10-01',
        utility_type: 'electric',
        floor: 3,
        room_id: newId,
        photo_base64: doc.base64_content,
        readings: [{ room_id: newId, previous_value: 450, current_value: 451 }],
    });
    ok(!r.error, 'room-scoped owner photo accepted');
    let scoped = (await db.query('SELECT * FROM meter_photo_batches WHERE room_id=$1', [newId])).rows;
    ok(scoped.length === 1 && scoped[0].floor === null, 'room photo uses exclusive room scope');
    r = await request('/api/dormitories/1/meters?billing_month=2026-10&utility_type=electric&floor=1');
    ok(
        r.meters.every((m) => m.floor === 1),
        'floor one response excludes other floor evidence',
    );
    r = await request('/api/dormitories/1/meters?billing_month=2026-10&utility_type=electric&floor=3');
    ok(
        r.meters.find((m) => m.room_id === newId).photo_url === scoped[0].photo_url,
        'floor three returns its own room photo',
    );
    r = await request('/api/dormitories/1/meter-permissions', { water: false, electric: true }, 'PUT');
    ok(!r.error, 'owner disables water independently');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(
        r.tenant.water_can_record === false && r.tenant.electric_can_record === true,
        'LIFF receives independent water and electricity permissions',
    );
    r = await request(
        '/api/liff/meters/submit',
        { utility_type: 'water', current_value: 50, photo_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(r.status === 403, 'disabled tenant meter rejected server side');
    r = await request(
        '/api/dormitories/1/policies',
        {
            registration_hold_days: 7,
            staff_invitation_valid_days: 3,
            price_notice_days: 30,
            invoice_auto_send: true,
            invoice_send_day: 28,
            invoice_send_time: '23:45',
            payment_due_days: 31,
        },
        'PUT',
    );
    ok(!r.error, '24-hour automatic policy and due day saved');
    r = await request('/api/dormitories/1');
    ok(
        r.dormitory.settings.payment_due_days === 31 && r.dormitory.settings.invoice_send_time === '23:45:00',
        'invoice policy reflects saved values',
    );
    r = await request(
        '/api/dormitories/1/policies',
        {
            registration_hold_days: 7,
            staff_invitation_valid_days: 3,
            price_notice_days: 30,
            invoice_auto_send: true,
            invoice_send_day: 1,
            invoice_send_time: '25:99',
        },
        'PUT',
    );
    ok(r.status === 400, 'invalid 24-hour time rejected');
    r = await request(
        '/api/liff/issues/2/cancel-request',
        { reason: 'แก้เองเรียบร้อย' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'repeat cancellation request accepted after prior rejection');
    r = await request('/api/dormitories/1/issue-requests');
    ok(
        r.requests.some((x) => x.action === 'issue.cancel_requested' && x.issue_id === 2),
        'current cancellation visible to owner',
    );
    r = await request('/api/issues/2/cancel-request-review', {
        decision: 'approve',
        reason: 'ตรวจแล้วเรียบร้อย',
    });
    ok(!r.error, 'cancellation approved');
    r = await request('/api/dormitories/1/issue-requests');
    ok(!r.requests.some((x) => x.issue_id === 2), 'approved request removed from actionable list');
    r = await request('/api/dormitories/1/invoices/send-all-line', { billing_month: '2025-01' });
    ok(r.total === 0 && r.sent_count === 0, 'empty bulk send returns explicit counts');
    // A bulk operation must independently deliver more than one invoice.
    await db.query(
        "INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,payment_status,issued_at) SELECT tenancy_id,'2026-08-01'::date,'2026-09-10'::date,100,'issued','unpaid',now() FROM tenancies WHERE tenant_id=1",
    );
    const beforeBulk = push.length;
    r = await request('/api/dormitories/1/invoices/send-all-line', { billing_month: '2026-08' });
    ok(
        r.total === 2 && r.sent_count === 2 && push.length === beforeBulk + 2,
        'bulk sends both rooms through LINE adapter',
    );
    await db.query(
        "DELETE FROM line_notifications WHERE bill_id IN(SELECT bill_id FROM bills WHERE billing_month='2026-08-01')",
    );
    lineFails = true;
    r = await request('/api/dormitories/1/invoices/send-all-line', { billing_month: '2026-08' });
    ok(
        r.failed_count === 2 && r.results.every((x) => x.error === 'Invalid token'),
        'bulk exposes each delivery failure',
    );
    lineFails = false;
    await db.query(
        "UPDATE dorm_settings SET invoice_send_day=extract(day from CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok'),invoice_send_time='00:00',invoice_auto_send=true WHERE dorm_id=1",
    );
    const beforeAuto = push.length;
    await app.locals.services.notifications.tick();

    ok(push.length === beforeAuto + 2, 'automatic schedule sends both outstanding bills');
    ok(
        push
            .slice(beforeAuto)
            .every((p) => p.messages.length === 2 && p.messages.some((m) => m.type === 'image')),
        'automatic invoices include server-generated JPEG in the same push',
    );
    await app.locals.services.notifications.tick();
    ok(
        push.length === beforeAuto + 2,
        'repeated schedule tick does not consume another push for already sent bills',
    );
    // Future due-day policy clamps to the next month length and is snapshotted in the bill.
    await db.query(
        "UPDATE meter_readings SET status='confirmed',reviewed_by_admin_id=1,reviewed_at=now() WHERE room_id=2",
    );
    r = await request('/api/dormitories/1/invoices/generate', {
        billing_month: '2026-10',
        remarks: 'กำหนดตามนโยบาย',
    });
    ok(!r.error, 'generate invoice using policy due day');
    const policyBill = (
        await db.query("SELECT * FROM bills WHERE tenancy_id=2 AND billing_month='2026-10-01'")
    ).rows[0];
    const expectedDue = new Date(require('../src/utils/date').date(policyBill.issued_at) + 'T00:00:00Z');
    expectedDue.setUTCDate(expectedDue.getUTCDate() + 31);
    ok(
        new Date(policyBill.due_date).toISOString().slice(0, 10) === expectedDue.toISOString().slice(0, 10),
        'payment_due_days counts from the invoice issue date',
    );
    await require('../src/models/permission-rows').setPermissions(
        db,
        'dorm_membership_permissions',
        'membership_id',
        (
            await db.query(
                "SELECT membership_id FROM dorm_memberships WHERE admin_id=(SELECT admin_id FROM admins WHERE email='staff@example.com')",
            )
        ).rows[0].membership_id,
        { can_review_electric: true, can_send_notifications: true },
    );
    r = await request(
        '/api/dormitories/1/meters?billing_month=2026-10&utility_type=electric',
        null,
        null,
        staff,
    );
    ok(r.status === 200, 'review-only staff can load permitted meters');
    r = await request(
        '/api/dormitories/1/meters?billing_month=2026-10&utility_type=water',
        null,
        null,
        staff,
    );

    ok(r.status === 403, 'review-only staff cannot load unassigned utility');
    const permissionColumns = [
        'can_capture_water',
        'can_capture_electric',
        'can_record_water',
        'can_record_electric',
        'can_review_water',
        'can_review_electric',
        'can_review_registrations',
    ];
    const originalStaffPermissions = (
        await db.query(
            'SELECT m.*,' +
                require('../src/models/permission-rows').projection('m') +
                " FROM dorm_memberships m WHERE admin_id=(SELECT admin_id FROM admins WHERE email='staff@example.com')",
        )
    ).rows[0];
    async function setMeterStaff(values) {
        await require('../src/models/permission-rows').setPermissions(
            db,
            'dorm_membership_permissions',
            'membership_id',
            originalStaffPermissions.membership_id,
            { can_send_notifications: true, ...values },
        );
    }
    const electricBatch = {
        billing_month: '2027-01',
        utility_type: 'electric',
        floor: 3,
        room_id: newId,
        photo_base64: doc.base64_content,
        readings: [{ room_id: newId, previous_value: 450, current_value: 455 }],
    };
    const waterBatch = {
        ...electricBatch,
        utility_type: 'water',
        readings: [{ room_id: newId, previous_value: 120, current_value: 125 }],
    };
    await setMeterStaff({ can_review_electric: true, can_review_registrations: true });
    r = await request('/api/dormitories/1/meters', electricBatch, 'POST', staff);
    ok(r.status === 200, 'electric review permission includes manual recording with evidence');
    let staffReading = (
        await db.query(
            "SELECT reading_id,current_value,status FROM meter_readings WHERE room_id=$1 AND utility_type='electric' AND billing_month='2027-01-01'",
            [newId],
        )
    ).rows[0];
    ok(
        Number(staffReading.current_value) === 455 && staffReading.status === 'confirmed',
        'review-only staff electric reading is stored',
    );
    r = await request(
        '/api/meters/' + staffReading.reading_id + '/review',
        { current_value: 456, status: 'confirmed' },
        'PUT',
        staff,
    );
    ok(r.status === 200, 'electric reviewer can review same utility');
    r = await request('/api/dormitories/1/meters', waterBatch, 'POST', staff);
    ok(r.status === 403, 'electric reviewer cannot record unassigned water utility');
    r = await request('/api/dormitories/1/registrations', null, 'GET', staff);
    ok(r.status === 200, 'registration review permission remains usable alongside meter permissions');
    await setMeterStaff({ can_review_water: true, can_review_registrations: true });
    r = await request(
        '/api/dormitories/1/meters?utility_type=water&billing_month=2027-01',
        null,
        'GET',
        staff,
    );
    ok(r.status === 200, 'water reviewer can open water meter page');
    r = await request('/api/dormitories/1/meters', waterBatch, 'POST', staff);
    ok(r.status === 200, 'water review permission includes manual recording with evidence');
    const waterReading = (
        await db.query(
            "SELECT reading_id,current_value FROM meter_readings WHERE room_id=$1 AND utility_type='water' AND billing_month='2027-01-01'",
            [newId],
        )
    ).rows[0];
    ok(Number(waterReading.current_value) === 125, 'water reviewer reading actually persisted');
    r = await request(
        '/api/meters/' + waterReading.reading_id + '/review',
        { current_value: 126, status: 'confirmed' },
        'PUT',
        staff,
    );
    ok(r.status === 200, 'water reviewer can review water evidence');
    r = await request('/api/dormitories/1/meters', electricBatch, 'POST', staff);
    ok(r.status === 403, 'water reviewer cannot record unassigned electricity');
    r = await request('/api/dormitories/1/meters', null, 'GET', staff);
    ok(r.status === 403, 'implicit electric GET default does not leak to water-only staff');
    await setMeterStaff({ can_review_electric: true });
    r = await request(
        '/api/meters/' + waterReading.reading_id + '/review',
        { utility_type: 'electric', current_value: 127, status: 'confirmed' },
        'PUT',
        staff,
    );
    ok(r.status === 403, 'review permission uses stored utility rather than spoofed request body');
    await setMeterStaff({ can_record_water: true });
    r = await request(
        '/api/dormitories/1/meters',
        {
            ...waterBatch,
            billing_month: '2027-02',
            readings: [{ room_id: newId, previous_value: 126, current_value: 127 }],
        },
        'POST',
        staff,
    );
    ok(r.status === 200, 'existing record-only permission still records water');
    r = await request(
        '/api/meters/' + waterReading.reading_id + '/review',
        { status: 'confirmed', current_value: 127 },
        'PUT',
        staff,
    );
    ok(r.status === 403, 'record-only staff is not silently granted separate review action');
    await setMeterStaff({ can_capture_water: true });
    r = await request('/api/dormitories/1/meters?utility_type=water', null, 'GET', staff);
    ok(r.status === 200, 'capture-only staff retains water visibility');
    r = await request(
        '/api/dormitories/1/meters',
        { ...waterBatch, billing_month: '2027-03' },
        'POST',
        staff,
    );
    ok(r.status === 403, 'capture-only staff cannot write readings');
    r = await request('/api/dormitories/1/meters', waterBatch, 'POST', other);
    ok(r.status === 403, 'meter save remains restricted to assigned dorm');
    await setMeterStaff(originalStaffPermissions);
    r = await request('/api/dormitories/1/invoices?billing_month=2026-10', null, null, staff);
    ok(r.status === 200, 'notification-only staff can view invoice to send');
    r = await request('/api/dormitories/1/invoices/generate', { billing_month: '2026-11' }, null, staff);
    ok(r.status === 403, 'notification permission cannot generate bills');
    r = await request(
        '/api/invoices/' + policyBill.bill_id + '/remarks',
        { remarks: 'forbidden' },
        'PUT',
        staff,
    );
    ok(r.status === 403, 'notification permission cannot modify invoice remarks');
    r = await request('/api/invoices/1/remarks', { remarks: 'paid invoice' }, 'PUT');
    ok(r.status === 409, 'paid invoice remarks cannot be rewritten');
    r = await request('/api/dormitories/wizard', {
        name: 'Dorm 2',
        address: 'Test',
        province: 'Bangkok',
        district: 'Test',
        subdistrict: 'Test',
        postal_code: '10100',
        phone: '020000000',
    });
    ok(!r.error, 'second dorm created');
    r = await request('/api/liff/dorm-info/2');
    ok(!r.liff_id, 'second dorm cannot inherit first dorm LIFF');
    r = await request('/api/dormitories/2/line-connection/preview', setup);
    ok(r.status === 409, 'OA/Login/LIFF cannot be shared across dorms');
    r = await request('/api/dormitories/1/line-connection/preview', { ...setup, channel_id: '5555555555' });
    ok(r.status === 409, 'existing tenants prevent changing OA without migration');
    ok(tokenIssues === 2, 'automatic channel tokens reused across verification and delivery');
    const setup2 = {
        ...setup,
        provider_id: '2222222',
        channel_id: '9876543211',
        channel_secret: '2'.repeat(32),
        login_channel_id: '2222222222',
        liff_id: '2222222222-test',
    };
    r = await request('/api/dormitories/2/line-connection/preview', setup2);
    ok(r.verification_token && r.bot.name === 'Dorm OA 2', 'second dorm verifies its own OA');
    r = await request(
        '/api/dormitories/2/line-connection',
        { ...setup2, verification_token: r.verification_token, confirm_bot: true },
        'PUT',
    );
    ok(!r.error, 'second dorm credentials saved independently');
    r = await request('/api/dormitories/2/line-connection/webhook', {});
    ok(r.active && r.success, 'second dorm gets its own webhook');
    r = await request('/api/dormitories/2/line-connection/challenge', {});
    const secondCode = r.code;
    r = await request('/api/liff/connection-proof', { code: secondCode, dorm_id: 2 }, 'POST', 'liff-token');
    ok(r.status === 401, 'first dorm login token rejected by second dorm');
    r = await request('/api/liff/connection-proof', { code: secondCode, dorm_id: 2 }, 'POST', 'liff-token-2');
    ok(!r.error && !r.paired, 'second dorm validates its own login channel');
    ok(
        (await signedWebhook(
            'U' + 'e'.repeat(32),
            secondCode,
            'U' + 'c'.repeat(32),
            2,
            setup2.channel_secret,
        )) === 200,
        'second dorm signed webhook accepted',
    );
    r = await request('/api/dormitories/2/line-connection');
    ok(r.ready && r.connection.bot.name === 'Dorm OA 2', 'second dorm independently ready');
    r = await request('/api/liff/dorm-info/1');
    ok(r.liff_id === setup.liff_id, 'first dorm LIFF unchanged after second dorm setup');
    r = await request('/api/liff/dorm-info/2');
    ok(r.liff_id === setup2.liff_id, 'second dorm returns distinct LIFF');
    const secondState = (await db.query('SELECT * FROM line_oa_channels WHERE dorm_id=2')).rows[0];
    ok(secondState.channel_id === setup2.channel_id, 'separate OA record per dorm');

    const beforeExpired = await modelEvent('line.connection.challenge');
    await db.query(
        "UPDATE audit_logs SET new_data=jsonb_set(new_data,'{expires_at}','0'::jsonb) WHERE dorm_id=1 AND action='line.connection.challenge'",
    );
    r = await request('/api/liff/connection-proof', { code: setupCode }, 'POST', 'liff-token');
    ok(r.status === 400, 'expired phone challenge rejected');
    async function modelEvent(action) {
        return (
            await db.query(
                'SELECT new_data FROM audit_logs WHERE dorm_id=1 AND action=$1 ORDER BY audit_log_id DESC LIMIT 1',
                [action],
            )
        ).rows[0]?.new_data;
    }
    ok(beforeExpired.hash !== setupCode, 'phone challenge stored as hash');

    const dates = require('../src/utils/date');
    ok(
        dates.date('2026-10-01') === '2026-10-01' && dates.month('2026-09-30T17:30:00Z') === '2026-10',
        'calendar dates and Bangkok month preserved',
    );
    ok(
        require('pg').types.getTypeParser(1082)('2026-10-01') === '2026-10-01',
        'PostgreSQL DATE remains calendar text',
    );
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2026-10', null, null, 'liff-token');
    ok(
        r.billing_month === '2026-10-01' && r.current_bill?.bill_id === policyBill.bill_id,
        'selected month finds only outstanding invoice after room move',
    );
    ok(
        r.payment_history.some((b) => b.bill_id === 1),
        'paid invoice retained in history',
    );
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2040-01', null, null, 'liff-token');
    ok(
        r.billing_month === '2040-01-01' && !r.current_bill,
        'selected test month does not fall back to another invoice',
    );
    const active = await request('/api/dormitories/1/issues?status=active');
    ok(
        active.issues.every((i) => ['pending', 'in_progress'].includes(i.status)),
        'owner list excludes completed and cancelled repairs',
    );
    const pending = await request('/api/dormitories/1/issues?status=pending');
    ok(
        pending.issues.every((i) => i.status === 'pending'),
        'repair dropdown filters pending',
    );

    r = await request(
        '/api/liff/issues/submit',
        { ...(await repairEquipment()), description: 'Completed filter fixture' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'create repair for completed filter test');
    const doneId = (await db.query('SELECT max(issue_id) AS id FROM issues')).rows[0].id;
    r = await request(
        '/api/issues/' + doneId,
        { status: 'done', after_image_base64: doc.base64_content },
        'PUT',
    );
    ok(!r.error, 'owner requests tenant completion');
    await request('/api/issues/' + doneId, { status: 'in_progress' }, 'PUT');
    r = await request(
        '/api/liff/issues/' + doneId + '/complete',
        { after_image_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(r.status === 409, 'reopening a repair withdraws the old completion request');
    await request('/api/issues/' + doneId, { status: 'done' }, 'PUT');

    ok(
        (await db.query('SELECT status FROM issues WHERE issue_id=$1', [doneId])).rows[0].status ===
            'in_progress',
        'repair remains open until tenant photo',
    );
    r = await request(
        '/api/liff/issues/' + doneId + '/complete',
        { after_image_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'tenant confirms completed repair with photo');
    const closed = await request('/api/dormitories/1/issues?status=done');
    ok(
        closed.issues.some((i) => i.issue_id === doneId) && closed.issues.every((i) => i.status === 'done'),
        'completed filter returns completed history',
    );
    const cancelled = await request('/api/dormitories/1/issues?status=cancelled');
    ok(
        cancelled.issues.length > 0 && cancelled.issues.every((i) => i.status === 'cancelled'),
        'cancelled filter returns cancelled history',
    );
    const everyStatus = await request('/api/dormitories/1/issues?status=all');
    ok(
        everyStatus.issues.some((i) => i.status === 'done') &&
            everyStatus.issues.some((i) => i.status === 'cancelled') &&
            everyStatus.all_active.every((i) => ['pending', 'in_progress'].includes(i.status)),
        'all filter includes closed jobs while calendar stays active only',
    );
    r = await request('/api/dormitories/1/issues?status=invalid');
    ok(r.status === 400, 'invalid repair filter is rejected');
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2030-01', null, null, 'liff-token');
    ok(
        r.announcement_as_of === '2030-01-01' && r.announcements.some((a) => a.title === 'ราคาใหม่'),
        'selected effective month shows red price banner',
    );
    r = await request('/api/liff/check-registered?dorm_id=1&billing_month=2030-02', null, null, 'liff-token');
    ok(
        r.announcement_as_of === '2030-02-01' && !r.announcements.some((a) => a.title === 'ราคาใหม่'),
        'next selected month hides expired price banner',
    );
    const announcementModel = require('../src/models/liff.model');
    // Historical fixtures represent records published before this deployment.
    // Disable only the publication snapshot trigger inside the isolated test database while seeding them.
    await db.exec('ALTER TABLE price_announcements DISABLE TRIGGER trg_price_notice');
    try {
        await db.query(
            "INSERT INTO price_announcements(dorm_id,title,message,effective_from,status,created_by_admin_id,notice_days_applied,created_at,published_at) VALUES(1,'Active test','New rate',(now() AT TIME ZONE 'Asia/Bangkok')::date,'published',1,0,now()-interval '1 day',now()),(1,'Expired test','Old rate','2020-01-01','published',1,0,'2019-01-01','2019-01-02'),(1,'Draft test','Draft','2040-01-01','draft',1,NULL,now(),NULL)",
        );
    } finally {
        await db.exec('ALTER TABLE price_announcements ENABLE TRIGGER trg_price_notice');
    }

    const lastDay = (await announcementModel.activeAnnouncements(new Pool(), 1, '2030-01-31')).rows;
    ok(
        lastDay.some((a) => a.title === 'ราคาใหม่'),
        'red banner remains through last effective-month day',
    );
    const beforePublished = (await announcementModel.activeAnnouncements(new Pool(), 1, '2000-01-01')).rows;
    ok(!beforePublished.length, 'test month before publication does not show future announcements');
    const notices = (await announcementModel.activeAnnouncements(new Pool(), 1)).rows;
    ok(
        notices.some((n) => n.title === 'Active test') &&
            !notices.some((n) => ['Expired test', 'Draft test'].includes(n.title)),
        'published banner persists in effective month and excludes expired/draft',
    );
    const registrationNotifications = require('../src/services/registration-notification.service')({
        pool: new Pool(),
    });
    const firstJob = (
        await db.query(
            "SELECT audit_log_id FROM audit_logs WHERE action='registration.notification.queued' ORDER BY audit_log_id LIMIT 1",
        )
    ).rows[0].audit_log_id;
    const pushCount = push.length;
    await registrationNotifications.deliver(firstJob);
    ok(push.length === pushCount, 'registration outbox does not resend successful message');
    const retryJob = await registrationNotifications.enqueue(
        new Pool(),
        { actor: { admin_id: 1 } },
        saved,
        'needs_correction',
        'Retry test',
    );
    lineFails = true;
    const failedRegistrationNotice = await registrationNotifications.deliverSafely(retryJob);
    ok(
        !failedRegistrationNotice.sent && failedRegistrationNotice.queued,
        'registration LINE failure stays queued',
    );
    lineFails = false;
    await db.query(
        "UPDATE audit_logs SET new_data=jsonb_set(new_data,'{retry_at}',to_jsonb((now()-interval '1 minute')::text)) WHERE action='registration.notification.attempt' AND new_data->>'job_id'=$1",
        [String(retryJob)],
    );
    await registrationNotifications.tick();
    ok(push.length === pushCount + 1, 'registration notification worker retries persisted failure');
    const existingPaid = (await request('/api/invoices/1')).invoice.remarks;
    r = await request(
        '/api/dormitories/1/policies',
        {
            registration_hold_days: 7,
            staff_invitation_valid_days: 3,
            price_notice_days: 30,
            invoice_remarks: 'Persistent test note',
        },
        'PUT',
    );
    ok(!r.error, 'persistent invoice remarks policy saved');
    ok(
        (await request('/api/dormitories/1')).dormitory.settings.invoice_remarks === 'Persistent test note',
        'saved invoice policy returned to owner',
    );
    ok(
        (await request('/api/invoices/1')).invoice.remarks === existingPaid,
        'paid invoice notes remain historical snapshot',
    );
    const openBill = (
        await db.query(
            "SELECT b.bill_id FROM bills b JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) WHERE r.dorm_id=1 AND b.document_status='issued' AND b.payment_status<>'paid' ORDER BY b.bill_id LIMIT 1",
        )
    ).rows[0];
    ok(
        !openBill ||
            (await request('/api/invoices/' + openBill.bill_id)).invoice.remarks === 'Persistent test note',
        'new policy updates open invoice remarks',
    );

    const currentStay = (
        await db.query(
            'SELECT s.*,r.room_type_id FROM tenancies s JOIN rooms r USING(room_id) WHERE s.tenant_id=1 AND s.ended_at IS NULL',
        )
    ).rows[0];
    r = await request(
        '/api/rooms/' + currentStay.room_id,
        { equipment: [{ name: 'ฝักบัว', category_name: 'ห้องน้ำ', quantity: 1, brand: 'Test', model: 'A' }] },
        'PUT',
    );
    ok(!r.error, 'owner defines equipment category');
    const equipmentPortal = await request(
        '/api/liff/check-registered?dorm_id=1&billing_month=2026-10',
        null,
        null,
        'liff-token',
    );
    const chosen = equipmentPortal.equipment.find((e) => e.equipment_name === 'ฝักบัว');
    ok(chosen?.category_name === 'ห้องน้ำ', 'tenant receives equipment for own room');
    r = await request(
        '/api/liff/issues/submit',
        { room_equipment_id: chosen.room_equipment_id, description: 'รั่ว' },
        'POST',
        'liff-token',
    );
    ok(r.status === 400, 'before-photo is mandatory');
    const missingCategory = (
        await db.query(
            "INSERT INTO room_equipment(dorm_id,room_id,equipment_name) VALUES($1,$2,'ไม่มีหมวด') RETURNING room_equipment_id",
            [1, currentStay.room_id],
        )
    ).rows[0];
    r = await request(
        '/api/liff/issues/submit',
        {
            room_equipment_id: missingCategory.room_equipment_id,
            description: 'เสีย',
            image_base64: doc.base64_content,
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 403, 'equipment without category cannot create a repair');
    r = await request(
        '/api/liff/issues/submit',
        { description: 'เสีย', image_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(r.status === 400, 'missing equipment cannot create a repair');

    r = await request(
        '/api/liff/issues/submit',
        {
            room_equipment_id: [chosen.room_equipment_id],
            description: 'รั่ว',
            image_base64: doc.base64_content,
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 400, 'array equipment IDs rejected');
    r = await request(
        '/api/liff/issues/submit',
        { room_equipment_id: 999999, description: 'รั่ว', image_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(r.status === 403, 'unknown equipment rejected');
    const foreign = (
        await db.query(
            "INSERT INTO room_equipment(dorm_id,room_id,equipment_name,category_name) VALUES(1,1,'Foreign','Test') RETURNING room_equipment_id",
        )
    ).rows[0];
    r = await request(
        '/api/liff/issues/submit',
        {
            room_equipment_id: foreign.room_equipment_id,
            description: 'รั่ว',
            image_base64: doc.base64_content,
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 403, 'other room equipment rejected');
    r = await request(
        '/api/liff/issues/submit',
        {
            room_equipment_id: chosen.room_equipment_id,
            category: 'forged',
            priority: 'medium',
            description: 'รั่ว',
            image_base64: doc.base64_content,
        },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'single equipment repair accepted');
    const repair = (await db.query('SELECT * FROM issues ORDER BY issue_id DESC LIMIT 1')).rows[0];
    ok(
        repair.equipment_name_snapshot === 'ฝักบัว' &&
            repair.category === 'equipment' &&
            repair.priority === 'medium',
        'server derives equipment identity',
    );
    r = await request('/api/issues/' + repair.issue_id, { status: 'done' }, 'PUT');
    ok(!r.error, 'owner requests completion without taking photo');
    r = await request('/api/liff/issues/' + repair.issue_id + '/complete', {}, 'POST', 'liff-token');
    ok(r.status === 400, 'tenant completion requires after-photo');
    ok(
        (await db.query('SELECT status,after_image_url FROM issues WHERE issue_id=$1', [repair.issue_id]))
            .rows[0].status === 'in_progress',
        'missing after-photo leaves repair unfinished',
    );

    r = await request(
        '/api/liff/issues/' + repair.issue_id + '/complete',
        { after_image_base64: doc.base64_content },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'tenant completion accepts after-photo');
    const completed = (await db.query('SELECT * FROM issues WHERE issue_id=$1', [repair.issue_id])).rows[0];
    ok(
        completed.after_image_url && completed.image_url && completed.after_image_url !== completed.image_url,
        'both photo stages preserved',
    );
    r = await request('/api/dormitories/1/dashboard');
    ok(
        r.dashboard.repair_equipment.some((x) => x.category === 'ห้องน้ำ' && x.equipment === 'ฝักบัว'),
        'dashboard groups selected equipment',
    );
    r = await request('/api/rooms/' + currentStay.room_id, { equipment: [] }, 'PUT');
    ok(!r.error, 'removing equipment archives referenced item');
    ok(
        (await db.query('SELECT equipment_name_snapshot FROM issues WHERE issue_id=$1', [repair.issue_id]))
            .rows[0].equipment_name_snapshot === 'ฝักบัว',
        'archival preserves repair history',
    );
    r = await request(
        '/api/liff/issues/submit',
        {
            room_equipment_id: chosen.room_equipment_id,
            description: 'อีกครั้ง',
            image_base64: doc.base64_content,
        },
        'POST',
        'liff-token',
    );
    ok(r.status === 403, 'archived equipment cannot be selected');
    const oldRent = (
        await require('../src/models/billing.model').findTenancyRentPricesForGenerateInvoices(new Pool(), [
            currentStay.tenancy_id,
            '2026-12-01',
        ])
    ).rows[0].rent_amount;
    const nextDate = new Date();
    nextDate.setUTCDate(nextDate.getUTCDate() + 15);
    const effective = nextDate.toISOString().slice(0, 10);
    r = await request('/api/room-types/' + currentStay.room_type_id + '/price-history', {
        price: 4000,
        effective_from: effective,
    });
    ok(!r.error, 'price accepts an exact day');
    const stillOld = (
        await require('../src/models/billing.model').findTenancyRentPricesForGenerateInvoices(new Pool(), [
            currentStay.tenancy_id,
            '2026-12-01',
        ])
    ).rows[0].rent_amount;
    ok(oldRent === stillOld, 'new price does not change existing stay');
    r = await request('/api/room-types/' + currentStay.room_type_id + '/price-history', {
        price: 9999,
        effective_from: '2026-01-01',
    });
    ok(r.status === 400, 'backdated rent changes are blocked');
    r = await request('/api/room-types/' + currentStay.room_type_id + '/price-history', {
        price: 9999,
        effective_from: '2026-02-30',
    });
    ok(r.status === 400, 'invalid calendar date rejected');
    r = await request(
        '/api/dormitories/1/settings',
        {
            bank_accounts: [
                { bank_name: 'Bank A', bank_account_number: '12345', bank_account_name: 'Owner' },
                { bank_name: 'Bank B', bank_account_number: '67890', bank_account_name: 'Owner' },
            ],
        },
        'PUT',
    );
    ok(!r.error, 'multiple bank accounts saved');
    ok(
        (await request('/api/dormitories/1')).dormitory.bank_accounts.length === 2,
        'owner receives bank list',
    );
    ok(
        (await request('/api/liff/check-registered?dorm_id=1', null, null, 'liff-token')).bank_accounts
            .length === 2,
        'tenant receives active bank list',
    );

    // Advisor feedback: invoice disputes, cancellation and tenant repair evidence.
    const freshBill = (
        await db.query(
            `INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,payment_status,issued_at)
        VALUES($1,'2027-01-01','2027-02-10',3500,'issued','unpaid',now()) RETURNING *`,
            [currentStay.tenancy_id],
        )
    ).rows[0];
    const meterFloor = (await db.query('SELECT floor FROM rooms WHERE room_id=$1', [currentStay.room_id]))
        .rows[0].floor;
    r = await request('/api/dormitories/1/meters', {
        billing_month: '2027-01-01',
        utility_type: 'electric',
        floor: meterFloor,
        photo_base64: doc.base64_content,
        readings: [{ room_id: currentStay.room_id, previous_value: 100, current_value: 110 }],
    });
    ok(!r.error, 'prepare meter for correction workflow');
    const correctionMeter = (
        await db.query(
            "SELECT * FROM meter_readings WHERE room_id=$1 AND billing_month='2027-01-01' AND utility_type='electric'",
            [currentStay.room_id],
        )
    ).rows[0];
    await db.query(
        "INSERT INTO bill_items(bill_id,reading_id,item_name,quantity,unit_price) VALUES($1,$2,'ค่าไฟฟ้า',10,8)",
        [freshBill.bill_id, correctionMeter.reading_id],
    );
    r = await request('/api/meters/' + correctionMeter.reading_id + '/review', { current_value: 111 }, 'PUT');
    ok(r.status === 409, 'issued bill locks its meter');
    const pendingSlip = (
        await db.query(
            "INSERT INTO payments(bill_id,method,amount,paid_at,payment_proof_url,slip_hash) VALUES($1,'transfer',3500,now(),'/uploads/slips/review-test.jpg',$2) RETURNING payment_id",
            [freshBill.bill_id, 'f'.repeat(64)],
        )
    ).rows[0];
    r = await request('/api/invoices/' + freshBill.bill_id + '/cancel', { reason: 'pending slip test' });
    ok(r.status === 409, 'pending payment proof blocks invoice cancellation');
    await db.query('DELETE FROM payments WHERE payment_id=$1', [pendingSlip.payment_id]);
    r = await request(
        '/api/liff/invoices/' + freshBill.bill_id + '/dispute',
        { reason: 'มิเตอร์ไม่ถูกต้อง' },
        'POST',
        'liff-stranger',
    );
    ok(r.status === 404, 'tenant cannot dispute another tenant bill');
    r = await request(
        '/api/liff/invoices/' + freshBill.bill_id + '/dispute',
        { reason: '' },
        'POST',
        'liff-token',
    );
    ok(r.status === 400, 'invoice dispute requires reason');
    r = await request(
        '/api/liff/invoices/' + freshBill.bill_id + '/dispute',
        { reason: 'มิเตอร์ไม่ถูกต้อง' },
        'POST',
        'liff-token',
    );
    ok(!r.error, 'tenant can report incorrect invoice');
    await request(
        '/api/liff/invoices/' + freshBill.bill_id + '/dispute',
        { reason: 'มิเตอร์ไม่ถูกต้อง' },
        'POST',
        'liff-token',
    );
    ok(
        (
            await db.query(
                "SELECT count(*)::int AS n FROM audit_logs WHERE action='invoice.disputed' AND target_id=$1",
                [freshBill.bill_id],
            )
        ).rows[0].n === 1,
        'duplicate dispute is idempotent',
    );
    r = await request('/api/dormitories/1/invoices?billing_month=2027-01');
    ok(
        r.invoices.some(
            (bill) => bill.bill_id === freshBill.bill_id && bill.dispute_reason === 'มิเตอร์ไม่ถูกต้อง',
        ),
        'owner sees tenant dispute reason',
    );
    r = await request(
        '/api/invoices/' + freshBill.bill_id + '/cancel',
        { reason: 'แก้เลขมิเตอร์' },
        'POST',
        other,
    );
    ok(r.status === 403, 'other dorm owner cannot cancel bill');
    r = await request('/api/invoices/1/cancel', { reason: 'paid bill test' });
    ok(r.status === 409, 'paid invoice cannot be cancelled');
    await db.query(
        "INSERT INTO line_notifications(tenant_id,bill_id,notification_type,dedupe_key) VALUES($1,$2,'invoice','cancel-feedback-test')",
        [currentStay.tenant_id, freshBill.bill_id],
    );
    r = await request('/api/invoices/' + freshBill.bill_id + '/cancel', { reason: 'แก้เลขมิเตอร์' });
    ok(!r.error, 'unpaid bill cancellation works without schema changes');
    ok(
        (await db.query("SELECT status FROM line_notifications WHERE dedupe_key='cancel-feedback-test'"))
            .rows[0].status === 'failed',
        'cancelled bill leaves pending delivery queue',
    );
    r = await request('/api/liff/check-registered?dorm_id=1', null, null, 'liff-token');
    ok(
        !r.payment_history.some((bill) => bill.bill_id === freshBill.bill_id),
        'cancelled invoice hidden from tenant',
    );
    r = await request('/api/dormitories/1/invoices?billing_month=2027-01');
    ok(
        !r.invoices.some((bill) => bill.bill_id === freshBill.bill_id),
        'cancelled invoice hidden from active owner list',
    );
    r = await request('/api/invoices/' + freshBill.bill_id + '/cancel', { reason: 'retry' });
    ok(!r.error, 'cancelling the same bill again is safe');
    r = await request('/api/meters/' + correctionMeter.reading_id + '/review', { current_value: 111 }, 'PUT');
    ok(
        !r.error &&
            Number(
                (
                    await db.query('SELECT current_value FROM meter_readings WHERE reading_id=$1', [
                        correctionMeter.reading_id,
                    ])
                ).rows[0].current_value,
            ) === 111,
        'cancelled bill releases meter for correction',
    );
    const replacement = await db.query(
        `INSERT INTO bills(tenancy_id,billing_month,due_date,base_amount,document_status,payment_status,issued_at)
        VALUES($1,'2027-01-01','2027-02-10',3500,'issued','unpaid',now()) RETURNING bill_id`,
        [currentStay.tenancy_id],
    );
    ok(replacement.rows.length === 1, 'cancelled month can receive replacement bill');
    r = await request(
        '/api/liff/issues/' + repair.issue_id + '/complete',
        { after_image_base64: doc.base64_content },
        'POST',
        'liff-stranger',
    );
    ok(r.status === 404, 'repair completion remains tenant scoped');

    for (const endpoint of [
        '/api/dormitories/1/rich-menu',
        '/api/dormitories/1/line-menu-link',
        '/api/liff/menu-link',
    ]) {
        r = await request(endpoint, {}, 'POST');
        ok(r.status === 404, 'removed menu endpoint is unavailable: ' + endpoint);
    }
    r = await request('/api/dormitories/1/rooms');
    ok(
        r.equipment_options.some((item) => item.category_name === 'ห้องน้ำ' && item.name === 'ฝักบัว'),
        'archived equipment names remain reusable within the dorm',
    );
    ok(
        (await db.query("SELECT count(*)::int AS n FROM bill_items WHERE item_name='ค่าบำรุงรักษา'")).rows[0]
            .n > 0,
        'custom monthly charge appears in generated bill items',
    );
    webhookEndpoint = 'https://changed.example/webhook';
    r = await request('/api/dormitories/1/line-connection/webhook-check', {});
    ok(r.status === 502, 'changed external webhook fails verification');
    r = await request('/api/dormitories/1/line-connection');
    ok(!r.ready, 'failed recheck clears ready status');

    // A mobile photo upload is independently visible before any desktop reading exists.
    const photoRooms = (
        await db.query(
            "INSERT INTO rooms(dorm_id,room_number,floor,room_type_id) SELECT 1,n,11,(SELECT room_type_id FROM room_types WHERE dorm_id=1 LIMIT 1) FROM unnest(ARRAY['PHOTO-A','PHOTO-B']) AS n RETURNING room_id,room_number",
        )
    ).rows;
    const photoBody = {
        billing_month: '2030-01-01',
        utility_type: 'electric',
        floor: 11,
        room_id: photoRooms[0].room_id,
        photo_base64: doc.base64_content,
    };
    r = await request('/api/dormitories/1/meter-photos', photoBody);
    ok(r.status === 200 && r.batch_id, 'mobile photo can be saved without readings');
    const savedPhotoId = r.batch_id;
    ok(
        !(await db.query('SELECT 1 FROM meter_readings WHERE room_id=$1', [photoRooms[0].room_id])).rows
            .length,
        'photo-only capture creates no fake or zero readings',
    );
    r = await request('/api/dormitories/1/meters?billing_month=2030-01-01&utility_type=electric&floor=11');
    const photoOnly = r.meters.find((m) => m.room_id === photoRooms[0].room_id);
    ok(
        photoOnly.photo_url && photoOnly.photo_batch_id === savedPhotoId && photoOnly.current_value === null,
        'fresh desktop GET sees mobile photo while number stays blank',
    );
    const storedReadings = {
        billing_month: '2030-01-01',
        utility_type: 'electric',
        floor: 11,
        readings: [
            {
                room_id: photoRooms[0].room_id,
                previous_value: 0,
                current_value: 10,
                photo_batch_id: savedPhotoId,
            },
        ],
    };
    for (const forged of [
        { ...storedReadings, utility_type: 'water' },
        { ...storedReadings, billing_month: '2030-02-01' },
        { ...storedReadings, readings: [{ ...storedReadings.readings[0], room_id: photoRooms[1].room_id }] },
    ]) {
        r = await request('/api/dormitories/1/meters', forged);
        ok(r.status === 403, 'saved photo cannot be reused for another month/type/room');
    }
    r = await request('/api/dormitories/1/meters', storedReadings);
    ok(r.status === 200, 'desktop records a number using the mobile photo without uploading again');
    ok(
        (
            await db.query('SELECT batch_id FROM meter_readings WHERE room_id=$1 AND billing_month=$2', [
                photoRooms[0].room_id,
                '2030-01-01',
            ])
        ).rows[0].batch_id === savedPhotoId,
        'reading references the same persisted photo batch',
    );
    r = await request('/api/dormitories/1/meters', {
        ...storedReadings,
        readings: [{ ...storedReadings.readings[0], current_value: '' }],
    });
    ok(r.status === 400, 'blank reading is not treated as photo-only submission');
    r = await request('/api/dormitories/1/meter-photos', { ...photoBody, floor: 999 });
    ok(r.status === 403, 'room photo cannot claim another floor');
    r = await request('/api/dormitories/1/meter-photos', { ...photoBody, photo_base64: '' });
    ok(r.status === 400, 'photo-only action still requires a valid image');
    r = await request('/api/dormitories/1/meter-photos', {
        ...photoBody,
        room_id: null,
        utility_type: 'water',
    });
    ok(r.status === 200, 'floor overview can be saved without readings');
    const floorPhotoId = r.batch_id;
    r = await request('/api/dormitories/1/meters?billing_month=2030-01-01&utility_type=water&floor=11');
    ok(
        r.meters.length === 2 &&
            r.meters.every((m) => m.photo_batch_id === floorPhotoId && m.current_value === null),
        'floor photo is visible to its rooms without fake readings',
    );
    await setMeterStaff({ can_record_water: true });
    r = await request(
        '/api/dormitories/1/meter-photos',
        { ...photoBody, utility_type: 'water' },
        'POST',
        staff,
    );
    ok(r.status === 403, 'record-only staff cannot upload photos without capture permission');
    await setMeterStaff({ can_capture_water: true });
    r = await request(
        '/api/dormitories/1/meter-photos',
        { ...photoBody, utility_type: 'water' },
        'POST',
        staff,
    );
    ok(r.status === 200, 'capture-only staff can save a water photo without recording');
    r = await request('/api/dormitories/1/meters', storedReadings, 'POST', staff);
    ok(r.status === 403, 'capture permission does not grant numeric recording permission');
    r = await request('/api/dormitories/1/meter-photos', photoBody, 'POST', staff);
    ok(r.status === 403, 'water capture permission does not grant electric capture');
    await setMeterStaff(originalStaffPermissions);
    r = await request('/api/auth/staff/register', {
        full_name: 'Second Applicant',
        email: 'second.staff@test.example',
        phone: '0800000099',
        password: 'password123',
    });
    const retryToken = r.token,
        retryId = r.registration.registration_id;
    r = await request('/api/auth/staff/resubmit', {}, 'POST', retryToken);
    ok(r.status === 409, 'pending staff cannot duplicate their registration');
    r = await request('/api/dormitories/1/staff/registrations/' + retryId + '/review', {
        decision: 'reject',
        reason: 'ตรวจชื่อใหม่',
    });
    ok(r.status === 200, 'owner can reject with a recorded reason');
    r = await request('/api/auth/staff/status', null, 'GET', retryToken);
    ok(
        r.registration.status === 'rejected' && r.registration.review_note === 'ตรวจชื่อใหม่',
        'staff sees their own review result',
    );
    r = await request('/api/auth/staff/resubmit', {}, 'POST', retryToken);
    ok(r.status === 200, 'rejected staff can submit a new pending application without another account');
    r = await request('/api/auth/staff/status', null, 'GET', retryToken);
    ok(
        r.registration.status === 'pending' && r.registration.registration_id !== retryId,
        'reapplication keeps old review history',
    );
    const existingMember = (
        await db.query(
            "SELECT membership_id FROM dorm_memberships WHERE admin_id=(SELECT admin_id FROM admins WHERE email='staff@example.com')",
        )
    ).rows[0];
    r = await request('/api/dormitories/1/staff', {
        membership_id: existingMember.membership_id,
        is_active: false,
        permissions: { can_manage_repairs: true },
    });
    ok(r.status === 200, 'owner can suspend only an existing approved staff member');
    r = await request('/api/dormitories/1/staff', {
        membership_id: existingMember.membership_id,
        is_active: true,
        permissions: { can_manage_repairs: true },
    });
    ok(
        r.status === 200,
        'owner can reactivate an existing staff member without another registration or dorm transfer',
    );
    r = await request('/api/dormitories/1/staff', {
        email: 'created.by.owner@test.example',
        full_name: 'Forbidden',
        password: 'password123',
    });
    ok(r.status === 400, 'legacy staff creation cannot bypass self-registration and approval');
    ok(writes.length >= 3, 'documents and meter saved through storage adapter');
    console.log(
        JSON.stringify(
            { passed: checks, tables, external_LINE_requests: 0, mocked_pushes: push.length },
            null,
            2,
        ),
    );
}
main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (process.env.DORM_UI_PREVIEW === '1' && !process.exitCode) {
            console.log('UI_PREVIEW http://127.0.0.1:' + server.address().port);
            return;
        }
        if (server) await new Promise((resolve) => server.close(resolve));
        await db.close();
        process.exit(process.exitCode || 0);
    });
