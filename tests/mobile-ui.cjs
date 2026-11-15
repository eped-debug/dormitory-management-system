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
    app.payments = Array.from({ length: 32 }, (_, i) => ({
        payment_id: i + 1,
        room_number: String(101 + i),
        floor: i < 21 ? 1 : 2,
        tenant_name: i === 0 ? 'สมชาย' : 'ผู้เช่าทดสอบ',
        verify_status: i % 2 ? 'verified' : 'pending',
        amount: 3500,
        paid_at: '2026-11-15T08:05:00Z',
        billing_month: '2026-11-01',
    }));
    app.refreshPaymentFloors();
    app.renderPayments();
    ok(d.querySelectorAll('#payments-tbody tr').length === 10, 'payments use page size before rendering');
    d.querySelector('.payment-pagination button:last-child').click();
    ok(app.visiblePayments()[0].payment_id === 11, 'next page preserves payment order');
    d.getElementById('payment-floor').value = '2';
    d.getElementById('payment-floor').dispatchEvent(new w.Event('change'));
    ok(
        app.visiblePayments().every((p) => p.floor === 2) &&
            d.getElementById('payment-page').textContent.includes('1 / 2'),
        'changing floor resets payment pagination',
    );
    d.getElementById('payment-status').value = 'pending';
    d.getElementById('payment-status').dispatchEvent(new w.Event('change'));
    ok(app.visiblePayments().length === 5, 'payment status and floor filters combine');
    d.getElementById('payment-floor').value = 'all';
    d.getElementById('payment-search').value = 'สมชาย';
    d.getElementById('payment-search').dispatchEvent(new w.Event('input'));
    ok(
        app.visiblePayments().length === 1 && app.visiblePayments()[0].payment_id === 1,
        'payment search uses tenant names',
    );
    ok(
        d.querySelector('.payment-date span').textContent === '15:05 น.',
        'payment time uses Bangkok time on a separate line',
    );
    d.getElementById('payment-search').value = 'ไม่พบ';
    d.getElementById('payment-search').dispatchEvent(new w.Event('input'));
    ok(
        d.querySelectorAll('#payments-tbody tr').length === 1 &&
            d.querySelector('.payment-pagination button:last-child').disabled,
        'empty filtered payment results disable paging',
    );
    app.renderRepairRequests([
        { action: 'appointment.reschedule', issue_id: 17, room_number: '202', reason: 'ไม่สะดวกวันเดิม' },
    ]);
    ok(
        d.querySelectorAll('.repair-request-card').length === 1 &&
            d.querySelector('.repair-request-reason').textContent === 'ไม่สะดวกวันเดิม',
        'reschedule requests render as separate styled cards',
    );
    let openedIssue;
    app.openRepairModal = (id) => {
        openedIssue = id;
    };
    d.querySelector('.repair-request-card button').click();
    await flush();
    ok(openedIssue === 17, 'reschedule card opens the correct issue');
    const thumbnail = d.createElement('a');
    thumbnail.href = '/uploads/repairs/before-test.png';
    thumbnail.innerHTML = '<img alt="ภาพก่อนซ่อม">';
    d.getElementById('view-repairs').append(thumbnail);
    const click = new w.MouseEvent('click', { bubbles: true, cancelable: true });
    thumbnail.querySelector('img').dispatchEvent(click);
    ok(
        click.defaultPrevented &&
            d.querySelector('dialog[open] .evidence-image')?.src.endsWith('before-test.png'),
        'owner repair photo opens in-page instead of a new tab',
    );
    d.querySelector('dialog[open]').close();
    ok(
        !d.querySelector('.time-wheel') && !d.body.textContent.includes('เวลา (24 ชั่วโมง)'),
        'all owner time controls use compact presentation',
    );
    owner.dom.window.close();
    const tenant = page('liff-app.html');
    const td = tenant.d,
        tw = tenant.w,
        liff = tenant.app;
    await flush();
    const select = td.getElementById('repair-priority');
    const trigger = select.parentElement.querySelector('[role=combobox]');
    ok(trigger && select.classList.contains('liff-native-select'), 'LIFF uses a consistent custom dropdown');
    trigger.click();
    ok(
        trigger.getAttribute('aria-expanded') === 'true' && td.querySelector('[role=listbox]'),
        'dropdown opens with listbox semantics',
    );
    trigger.dispatchEvent(new tw.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    trigger.dispatchEvent(new tw.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    ok(
        select.value === 'urgent' &&
            trigger.textContent.includes('เร่งด่วน') &&
            trigger.querySelector('.priority-dot.urgent'),
        'keyboard selection updates the original field and urgency color',
    );
    select.disabled = true;
    await flush();
    ok(trigger.disabled, 'custom dropdown follows native disabled state');
    select.disabled = false;
    await flush();
    liff.portalData = {
        equipment: [{ room_equipment_id: 1, category_name: 'ห้องน้ำ', equipment_name: 'ฝักบัว' }],
    };
    const category = td.getElementById('repair-category');
    category.innerHTML = '<option value="">เลือกหมวด</option><option value="ห้องน้ำ">ห้องน้ำ</option>';
    await flush();
    category.parentElement.querySelector('[role=combobox]').click();
    [...td.querySelectorAll('[role=option]')].find((el) => el.textContent === 'ห้องน้ำ').click();
    ok(category.value === 'ห้องน้ำ', 'dynamic equipment categories remain selectable');
    trigger.click();
    trigger.dispatchEvent(new tw.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    ok(
        trigger.getAttribute('aria-expanded') === 'false',
        'Escape closes dropdown without changing the selected value',
    );
    liff.renderPaymentHistory([{ bill_id: 9, billing_month: '2026-11-01', payment_status: 'unpaid' }]);
    [...td.querySelectorAll('button')]
        .find((button) => button.textContent.startsWith('แจ้งบิลไม่ถูกต้อง'))
        .click();
    await flush();
    const box = td.querySelector('dialog[open]');
    ok(
        box.querySelector('[aria-label="ปิดหน้าต่าง"] .material-symbols-outlined').textContent === 'cancel' &&
            ![...box.querySelectorAll('button')].some((b) => b.textContent.trim() === 'ปิด'),
        'tenant popup replaces text close button with an accessible cancel icon',
    );
    ok(
        box.querySelectorAll('form .dialog-actions > button').length === 2 &&
            box.querySelector('form .dialog-actions > button').textContent === 'ยกเลิก',
        'popup actions place cancel and submit in one row',
    );
    box.querySelector('[aria-label="ปิดหน้าต่าง"]').click();
    ok(!td.querySelector('dialog[open]'), 'popup cancel icon closes the dialog');
    ok(
        !td.getElementById('slip-paid-at') &&
            td.querySelector('.payment-time-note').textContent.includes('สลิป'),
        'payment submission explains automatic timestamp and actual bank-time verification',
    );
    liff.openRepairDetails({
        issue_id: 17,
        equipment_name_snapshot: 'ฝักบัว',
        equipment_category_snapshot: 'ห้องน้ำ',
        status: 'in_progress',
        description: 'รั่ว',
        image_url: '/uploads/repairs/before-test.png',
        after_image_url: '/uploads/repairs/after-test.png',
        scheduled_at: '2026-11-16T07:00:00Z',
        appointment_status: 'confirmed',
    });
    await flush();
    const details = td.querySelector('dialog.repair-detail-dialog');
    ok(
        details.querySelector('.repair-detail-hero h4').textContent === 'ฝักบัว' &&
            details.querySelector('.repair-detail-facts').textContent.includes('ห้องน้ำ'),
        'repair detail shows actual equipment and category in structured fields',
    );
    ok(
        details.querySelectorAll('.repair-photo-grid figure').length === 2 &&
            details.querySelector('.repair-appointment-card'),
        'repair detail groups before/after photos and appointment information',
    );
    details.querySelector('.repair-photo-button').click();
    await flush();
    ok(
        td.querySelector('.repair-image-dialog .repair-full-image')?.src.endsWith('before-test.png'),
        'tenant repair thumbnail opens an enlarged in-page photo',
    );
    td.querySelector('.repair-image-dialog').close();
    details.close();
    liff.openRepairDetails({ issue_id: 1, category: 'plumbing', status: 'pending' });
    await flush();
    ok(
        td.querySelectorAll('.repair-photo-missing').length === 2 &&
            td.querySelector('.repair-detail-hero').textContent.includes('รายการเดิม'),
        'legacy missing equipment and photos are explained without invented evidence',
    );
    td.querySelector('dialog.repair-detail-dialog').close();
    const originalReader = tw.FileReader;
    const readers = [];
    tw.FileReader = class {
        constructor() {
            readers.push(this);
        }
        readAsDataURL() {}
    };
    liff.currentRepairPhotoBase64 = 'old-photo';
    const photoInput = { files: [{ type: 'image/jpeg', size: 100 }], value: 'test' };
    liff.previewRepairPhoto({ target: photoInput });
    ok(!liff.currentRepairPhotoBase64, 'changing before-photo clears previous photo while reading');
    liff.previewRepairPhoto({ target: { files: [], value: '' } });
    readers[0].onload({ target: { result: 'stale-photo' } });
    ok(!liff.currentRepairPhotoBase64, 'cancelled photo read cannot restore a stale image');
    tw.FileReader = originalReader;
    let repairPayload;
    liff.request = async (url, options) => {
        repairPayload = JSON.parse(options.body);
        return { json: async () => ({ message: 'บันทึกแล้ว' }) };
    };
    liff.checkStatus = async () => {};
    td.getElementById('repair-category').value = 'ห้องน้ำ';
    td.getElementById('repair-category').dispatchEvent(new tw.Event('change'));
    td.getElementById('repair-equipment').value = '1';
    td.getElementById('repair-desc').value = 'น้ำรั่ว';
    liff.currentRepairPhotoBase64 = 'data:image/png;base64,test-photo';
    await liff.submitRepairIssue({
        preventDefault() {},
        target: td.getElementById('repair-equipment').closest('form'),
    });
    ok(
        repairPayload.room_equipment_id === 1 && repairPayload.image_base64,
        'repair submit preserves selected equipment and mandatory before-photo',
    );
    ok(
        !liff.currentRepairPhotoBase64 &&
            !td.getElementById('repair-category').value &&
            !td.getElementById('repair-equipment').value,
        'successful repair clears equipment and photo for the next report',
    );
    tenant.dom.window.close();
    console.log('Mobile owner and LIFF UI: ' + checks + ' checks passed.');
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
