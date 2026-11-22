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
    const { app, d, w, dom } = page('index.html');
    try {
        const originalStaffLoad = app.loadStaff;
        app.openStaffRegister();
        let form = d.querySelector('dialog form');
        ok(
            form.querySelectorAll('input').length === 4 && !form.querySelector('select'),
            'signup has only name email phone password and no dorm choice',
        );
        for (const [k, v] of Object.entries({
            full_name: 'Applicant',
            email: 'staff@test.example',
            phone: '0800000001',
            password: 'password123',
        }))
            form.elements[k].value = v;
        let request;
        app.api = async (url, opts) => {
            request = { url, body: JSON.parse(opts.body) };
            return {
                token: 'test',
                admin: { admin_id: 2, role: 'staff', full_name: 'Applicant' },
                registration: { status: 'pending' },
                message: 'รออนุมัติ',
            };
        };
        app.loadDormitories = async () => {};
        form.dispatchEvent(new w.Event('submit', { cancelable: true }));
        await flush();
        ok(
            request.url === '/api/auth/staff/register' &&
                !('dorm_id' in request.body) &&
                !('role' in request.body),
            'signup sends no dorm or role selection',
        );
        ok(app.currentUser.role === 'staff', 'registered account stays staff');
        app.api = async () => ({ registration: { status: 'pending' } });
        await app.showStaffWaiting();
        ok(
            !d.getElementById('staff-waiting-screen').hidden &&
                d.getElementById('staff-waiting-screen').textContent.includes('รอเจ้าของอนุมัติ'),
            'unassigned staff sees approval waiting state',
        );
        app.showLandingPage();
        ok(d.getElementById('staff-waiting-screen').hidden, 'waiting state clears on navigation');
        app.currentDorm = { dorm_id: 7, name: 'Dorm 7', access_role: 'owner' };
        app.currentUser = { admin_id: 1, role: 'owner' };
        app.openStaffApproval();
        form = d.querySelector('dialog form');
        form.elements.full_name.value = 'Applicant';
        form.elements.phone.value = '0800000001';
        app.api = async (url, opts) => {
            request = { url, body: JSON.parse(opts.body) };
            return { registrations: [{ registration_id: 9, full_name: 'Applicant', phone: '0800000001' }] };
        };
        form.dispatchEvent(new w.Event('submit', { cancelable: true }));
        await flush();
        ok(
            request.url === '/api/dormitories/7/staff/registrations/search' &&
                d.querySelector('.staff-search-result'),
            'owner searches by both identity fields',
        );
        d.querySelector('.staff-search-result button').click();
        await flush();
        const approve = [...d.querySelectorAll('dialog')].at(-1);
        ok(
            approve.querySelectorAll('input[type=checkbox]').length === 13 &&
                !approve.querySelector('input[type=password]'),
            'owner chooses permissions without creating password',
        );
        approve.querySelector('input[name=can_record_electric]').checked = true;
        app.api = async (url, opts) => {
            request = { url, body: JSON.parse(opts.body) };
            return { message: 'อนุมัติแล้ว' };
        };
        app.loadStaff = async () => {};
        approve.querySelector('form').dispatchEvent(new w.Event('submit', { cancelable: true }));
        await flush();
        ok(
            request.url.endsWith('/9/review') &&
                request.body.decision === 'approve' &&
                request.body.permissions.can_record_electric === true,
            'approval uses selected registration and exact permissions',
        );
        app.api = async () => ({
            staff: [
                {
                    membership_id: 1,
                    full_name: '<img src=x onerror=alert(1)>',
                    email: 'staff@test.example',
                    phone: '0800000001',
                    is_active: true,
                },
            ],
        });
        await originalStaffLoad.call(app);
        ok(
            d.getElementById('staff-tbody').textContent.includes('<img') &&
                !d.getElementById('staff-tbody').querySelector('img'),
            'publicly registered names render as text instead of executable markup',
        );
        console.log('Staff registration UI: ' + checks + ' checks passed.');
    } finally {
        dom.window.close();
    }
}
main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
