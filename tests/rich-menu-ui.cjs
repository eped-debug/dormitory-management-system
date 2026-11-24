'use strict';
const assert = require('node:assert/strict'),
    fs = require('node:fs'),
    path = require('node:path'),
    vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const dom = new JSDOM(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), {
    url: 'https://test.example',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
});
const w = dom.window,
    d = w.document;
w.matchMedia = () => ({ matches: false });
w.addEventListener = () => {};
w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event('close'));
};
const timers = [];
w.setInterval = (fn) => {
    timers.push(fn);
    return timers.length;
};
w.clearInterval = () => {};
for (const f of [
    'calendar.js',
    'invoice.js',
    'app.js',
    'v32-ui.js',
    'owner-features.js',
    'line-connection.js',
    'owner-refinements.js',
    'schema-v2-ui.js',
    'owner-workflows.js',
    'owner-mobile.js',
    'staff-registration.js',
])
    new vm.Script(fs.readFileSync(path.join(root, 'public/js', f), 'utf8')).runInContext(
        dom.getInternalVMContext(),
    );
const app = vm.runInContext('App', dom.getInternalVMContext());
let calls = [],
    bound = false,
    counts = { registrations: 3, payments: 2, repairs: 1 };
app.api = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.includes('/rich-menu/install')) return { message: 'ติดตั้งแล้ว' };
    if (url.endsWith('/rich-menu')) return { ready: true, tenants: {}, team: {} };
    if (url.endsWith('/work-counts')) return { counts };
    if (url.endsWith('/line-menu/me')) {
        if (options.method === 'POST') return { message: 'DORM-LINK ' + 'a'.repeat(48) };
        if (options.method === 'DELETE') bound = false;
        return { bound, applied: bound, basic_id: '@test', menu_ready: true };
    }
    if (url.includes('/activity'))
        return {
            activities: [
                {
                    summary: 'แก้ไขห้องพัก',
                    actor_name: '<img src=x onerror=alert(1)>',
                    created_at: new Date().toISOString(),
                    fields: ['สถานะ'],
                    changes: { สถานะ: 'maintenance' },
                },
            ],
            next_before: null,
        };
    return {};
};
app.lineRequest = async () => ({
    ready: true,
    configured: true,
    connection: { bot: { name: 'Test', basic_id: '@test' } },
});
app.confirmDialog = async () => true;
app.showToast = () => {};
app.currentDorm = { dorm_id: 1, name: 'Test Dorm', access_role: 'owner', permissions: {} };
app.currentUser = { admin_id: 1, full_name: 'Owner' };
app.token = 'test';
app.dorms = [app.currentDorm];
new vm.Script(fs.readFileSync(path.join(root, 'public/js/line-menu-activity.js'), 'utf8')).runInContext(
    dom.getInternalVMContext(),
);
const flush = () => new Promise((resolve) => setImmediate(resolve));
let checks = 0;
const ok = (v, m) => {
    assert.ok(v, m);
    checks++;
};
(async () => {
    await app.loadLineConnectionStatus();
    ok(
        d.getElementById('install-tenant-rich-menu') &&
            !d.getElementById('install-tenant-rich-menu').disabled,
        'tenant install visible beside OA setup',
    );
    d.getElementById('install-tenant-rich-menu').click();
    await flush();
    ok(
        calls.some(
            (c) => c.url.endsWith('/rich-menu/install') && JSON.parse(c.options.body).kind === 'tenants',
        ),
        'install button posts correct group',
    );
    d.getElementById('install-team-rich-menu').click();
    await flush();
    ok(
        calls.some((c) => c.options.body && JSON.parse(c.options.body).kind === 'team'),
        'team installation button works',
    );
    ok(
        d.getElementById('bind-personal-line').closest('#account-menu'),
        'personal linking survives old sidebar footer removal',
    );
    await app.openPersonalLine();
    let box = d.querySelector('.line-menu-dialog[open]');
    ok(box.textContent.includes('@test'), 'binding shows target OA');
    [...box.querySelectorAll('button')].find((b) => b.textContent.includes('สร้างรหัส')).click();
    await flush();
    ok(/^DORM-LINK /.test(box.querySelector('textarea').value), 'binding creates code only in dialog');
    bound = true;
    [...box.querySelectorAll('button')].find((b) => b.textContent.includes('ตรวจสอบการผูก')).click();
    await flush();
    ok(
        box.textContent.includes('ผูกบัญชีและเปิดเมนู') && !box.querySelector('textarea'),
        'confirmed binding clears temporary code',
    );
    box.close();
    ok(d.querySelectorAll('.activity-toolbar').length === 9, 'history action exists in every view');
    const repairView = d.getElementById('view-repairs');
    ok(
        repairView.children.length === 2 &&
            repairView.firstElementChild.classList.contains('repair-main') &&
            repairView.lastElementChild.classList.contains('repair-calendar'),
        'history preserves the two original repair grid columns',
    );
    ok(
        repairView.querySelector(':scope > .repair-main > .activity-toolbar'),
        'repair history stays inside the existing main column',
    );

    d.querySelector('#view-rooms .activity-toolbar button').click();
    await flush();
    box = d.querySelector('.line-menu-dialog[open]');
    ok(
        box.textContent.includes('แก้ไขห้องพัก') && box.textContent.includes('maintenance'),
        'history displays action and change',
    );
    ok(!box.querySelector('img[src="x"]'), 'actor names rendered as text, not HTML');
    box.close();
    // Run the periodic task with the actual permission-aware count endpoint.
    d.getElementById('app-layout').style.display = 'flex';
    for (const task of timers) await task();
    await flush();
    ok(
        d.getElementById('pending-reg-badge').textContent === '3' &&
            d.getElementById('pending-payments-badge').textContent === '2' &&
            d.getElementById('pending-repairs-badge').textContent === '1',
        'three red counters show server counts',
    );
    counts = { registrations: 0, payments: 0, repairs: 0 };
    for (const task of timers) await task();
    await flush();
    ok(
        [...d.querySelectorAll('[data-work-count]')].every((b) => b.hidden),
        'zero counts hide badges',
    );
    app.currentDorm = { ...app.currentDorm, access_role: 'staff' };
    await app.openPersonalLine();
    ok(
        d.querySelector('.line-menu-dialog[open]'),
        'staff can open personal linking without access to settings',
    );
    console.log(JSON.stringify({ passed: checks }));
})()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => dom.window.close());
