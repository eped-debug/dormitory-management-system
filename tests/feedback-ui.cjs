'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
let checks = 0;
const ok = (value, message) => {
    assert.ok(value, message);
    checks++;
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
function page(file) {
    const html = fs.readFileSync(path.join(root, 'public', file), 'utf8');
    const dom = new JSDOM(html, { url: 'https://test.example/', runScripts: 'outside-only' });
    const w = dom.window;
    w.matchMedia = () => ({ matches: false });
    w.addEventListener = () => {};
    w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const src = match[1].match(/src="([^"?]+)(?:\?[^\"]*)?"/);
        if (src && !src[1].startsWith('js/')) continue;
        if (src && src[1].includes('rmuti-theme')) continue;
        const code = src ? fs.readFileSync(path.join(root, 'public', src[1]), 'utf8') : match[2];
        if (code.trim()) new vm.Script(code).runInContext(dom.getInternalVMContext());
    }
    return {
        dom,
        w,
        d: w.document,
        app: vm.runInContext(file === 'index.html' ? 'App' : 'LiffApp', dom.getInternalVMContext()),
    };
}
async function main() {
    const owner = page('index.html');
    const { app, d, w } = owner;
    app.currentUser = { admin_id: 1, role: 'owner' };
    app.token = 'sample';
    const dorm = { dorm_id: 7, name: 'Dorm 7', access_role: 'owner', permissions: {} };
    for (const method of [
        'loadDashboard',
        'loadSettings',
        'loadRooms',
        'loadMeters',
        'loadStaff',
        'loadPayments',
        'loadInvoices',
    ])
        app[method] = async () => {};
    app.api = async (url) => {
        if (url === '/api/auth/me') return { admin: app.currentUser };
        if (url === '/api/dormitories') return { dormitories: [dorm] };
        throw Error('Unexpected API ' + url);
    };
    w.localStorage.setItem('dorm_navigation_1', JSON.stringify({ dormId: 7, view: 'settings' }));
    await app.init();
    ok(
        app.currentDorm.dorm_id === 7 && app.currentView === 'settings',
        'refresh restores permitted dorm and menu',
    );
    app.switchView('rooms');
    app.currentDorm = null;
    await app.loadDormitories();
    ok(app.currentView === 'rooms', 'later navigation replaces saved page');
    d.getElementById('toggle-sidebar').click();
    await flush();
    ok(d.getElementById('app-layout').classList.contains('sidebar-collapsed'), 'sidebar collapses');
    ok(
        d.getElementById('toggle-sidebar').textContent === 'chevron_right' &&
            d.getElementById('toggle-sidebar').parentElement === d.querySelector('.sidebar') &&
            !d.querySelector('.sidebar').inert,
        'collapsed rail keeps navigation accessible with a top chevron',
    );
    ok(
        d.querySelector('.sidebar [data-view=rooms]').getAttribute('aria-label') === 'ข้อมูลห้องพัก',
        'icon-only navigation has accessible names',
    );
    d.getElementById('toggle-sidebar').click();
    await flush();
    ok(
        d.getElementById('toggle-sidebar').getAttribute('aria-expanded') === 'true',
        'sidebar reopens with accessible state',
    );
    ok(
        d.getElementById('toggle-sidebar').textContent === 'chevron_left',
        'expanded sidebar has left chevron',
    );
    app.currentDorm = null;
    w.localStorage.setItem('dorm_navigation_1', JSON.stringify({ dormId: 999, view: 'settings' }));
    await app.loadDormitories();
    ok(
        !app.currentDorm && d.getElementById('dorm-select-screen').style.display === 'block',
        'removed dorm access does not restore hidden content',
    );
    app.currentDorm = dorm;
    app.rooms = [
        {
            room_id: 1,
            floor: 1,
            room_number: '101',
            status: 'occupied',
            room_rate: 3500,
            tenant_name: 'Tenant',
            equipment: [
                { name: 'ฝักบัว', category_name: 'ห้องน้ำ', quantity: 1 },
                { name: 'หลอดไฟ', category_name: 'ไฟฟ้า', quantity: 2 },
            ],
        },
    ];
    app.renderRoomCards(app.rooms);
    ok(
        d.querySelector('.room-status-occupied') &&
            !d.getElementById('rooms-tbody').textContent.includes('ฝักบัว'),
        'room card keeps equipment out of summary',
    );
    app.openRoomDetails(1);
    ok(
        d.querySelectorAll('dialog .equipment-category').length === 2,
        'room details group equipment by category',
    );
    d.querySelector('dialog').close();
    app.populateAmenitiesCheckboxes('single-amenities-checkboxes');
    const add = [...d.querySelectorAll('#single-amenities-checkboxes button')].find(
        (el) => el.textContent === 'เพิ่มอุปกรณ์',
    );
    add.click();
    const category = d.querySelector('#single-amenities-checkboxes [data-key=category_name]');
    category.value = 'ห้องน้ำ';
    category.dispatchEvent(new w.Event('input'));
    const name = d.querySelector('#single-amenities-checkboxes [data-key=name]');
    name.dispatchEvent(new w.Event('focus'));
    ok(
        d.getElementById(name.getAttribute('list')).textContent === 'ฝักบัว',
        'equipment suggestions use selected category only',
    );
    name.value = 'ก๊อกน้ำ';
    add.click();
    const second = d.querySelectorAll('#single-amenities-checkboxes [data-key=category_name]')[1];
    second.value = 'ห้องน้ำ';
    second.dispatchEvent(new w.Event('input'));
    const secondName = d.querySelectorAll('#single-amenities-checkboxes [data-key=name]')[1];
    secondName.dispatchEvent(new w.Event('focus'));
    ok(
        d.getElementById(secondName.getAttribute('list')).textContent.includes('ก๊อกน้ำ'),
        'new names remain available within their category',
    );
    app.tenants = Array.from({ length: 31 }, (_, i) => ({ floor: i < 20 ? 1 : 2, tenant_id: i }));
    app.visibleTenants();
    d.getElementById('tenant-floor').value = '2';
    d.getElementById('tenant-size').value = '10';
    ok(
        app.visibleTenants().length === 10 && app.visibleTenants().every((item) => item.floor === 2),
        'tenant filtering precedes pagination',
    );
    d.getElementById('tenant-filters').dataset.page = '2';
    ok(app.visibleTenants().length === 1, 'tenant next page retains remaining row');
    app.registrations = [{ floor: 1 }, { floor: 2 }];
    app.visibleRegistrations();
    d.getElementById('registration-floor').value = '2';
    ok(app.visibleRegistrations().length === 1, 'registration filtering is independent');
    const previousLinkAPI = app.api;
    app.api = async (url) => {
        ok(url === '/api/dormitories/7/line-menu-link', 'self-link starts from the selected dorm');
        return {
            url: 'https://liff.line.me/test?dorm_id=7&menu_link=sample',
            role: 'staff',
            menu_labels: ['บันทึกมิเตอร์'],
            expires_in: 600,
        };
    };
    d.querySelector('.sidebar [aria-label="ผูกเมนู LINE ของฉัน"]').click();
    await flush();
    const linkDialog = d.querySelector('dialog[open]');
    ok(
        linkDialog.querySelectorAll('.line-account-link-steps li').length === 3 &&
            linkDialog.textContent.includes('เจ้าหน้าที่') &&
            linkDialog.textContent.includes('บันทึกมิเตอร์'),
        'staff linking dialog explains the steps and current menu permissions',
    );
    linkDialog.close();
    app.api = previousLinkAPI;
    const links = d.createElement('div');
    links.innerHTML = app.documentLink({ storage_key: '/uploads/documents/sample.pdf', name: 'เอกสารทดสอบ' });
    d.body.append(links);
    links.querySelector('button').click();
    ok(d.querySelector('dialog[open] iframe')?.src.endsWith('sample.pdf'), 'document opens PDF inside page');
    d.querySelector('dialog').close();
    ok(
        !d.getElementById('policy-invoice_auto_send') &&
            d.getElementById('view-invoices').textContent.includes('ส่งบิลทุกวันที่'),
        'schedule appears in billing only with new label',
    );
    owner.dom.window.close();

    const tenant = page('liff-app.html');
    const liff = tenant.app,
        td = tenant.d;
    let sent;
    liff.request = async (url, options) => {
        sent = { url, body: JSON.parse(options.body) };
        return { ok: true, json: async () => ({ message: 'saved' }) };
    };
    liff.checkStatus = async () => {};
    tenant.w.DormUI.notice = () => {};
    liff.renderPaymentHistory([{ bill_id: 9, billing_month: '2026-11-01', payment_status: 'unpaid' }]);
    [...td.querySelectorAll('button')]
        .find((button) => button.textContent.startsWith('แจ้งบิลไม่ถูกต้อง'))
        .click();
    td.querySelector('dialog textarea').value = 'เลขมิเตอร์ผิด';
    td.querySelector('dialog form').dispatchEvent(new tenant.w.Event('submit', { cancelable: true }));
    await flush();
    ok(
        sent.url === '/api/liff/invoices/9/dispute' && sent.body.reason === 'เลขมิเตอร์ผิด',
        'tenant sends selected bill and reason',
    );
    liff.renderRepairHistory([
        { issue_id: 7, status: 'in_progress', completion_requested: true, description: 'test' },
    ]);
    [...td.querySelectorAll('button')]
        .find((button) => button.textContent.startsWith('ถ่ายรูปหลังซ่อม'))
        .click();
    ok(
        td.querySelector('dialog input[type=file]').accept.includes('image/png') &&
            td.querySelector('dialog button.btn-primary').disabled,
        'tenant photo must load before confirming repair',
    );
    tenant.dom.window.close();
    console.log('Advisor feedback UI: ' + checks + ' checks passed.');
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
