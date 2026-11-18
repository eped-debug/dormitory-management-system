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
function page(file, scripts) {
    const dom = new JSDOM(fs.readFileSync(path.join(root, 'public', file), 'utf8'), {
        url: 'https://test.example/',
        runScripts: 'outside-only',
    });
    const w = dom.window;
    const listen = w.addEventListener.bind(w);
    w.addEventListener = (type, ...args) => {
        if (type !== 'DOMContentLoaded') listen(type, ...args);
    };
    w.matchMedia = () => ({ matches: false });
    w.alert = () => {};
    w.confirm = () => true;
    w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    for (const script of scripts)
        new vm.Script(fs.readFileSync(path.join(root, 'public', script), 'utf8'), {
            filename: script,
        }).runInContext(dom.getInternalVMContext());
    return { dom, w, read: (expression) => vm.runInContext(expression, dom.getInternalVMContext()) };
}
async function main() {
    const owner = page('index.html', [
        'js/calendar.js',
        'js/invoice.js',
        'js/app.js',
        'js/v32-ui.js',
        'js/owner-features.js',
        'js/line-connection.js',
        'js/owner-refinements.js',
        'js/schema-v2-ui.js',
        'js/owner-workflows.js',
    ]);
    const app = owner.read('App');
    const realOwnerAPI = app.api;
    const d = owner.w.document;
    app.currentDorm = { dorm_id: 1, access_role: 'staff', permissions: { can_manage_repairs: true } };
    app.applyPermissions();
    ok(!d.querySelector('[data-view="repairs"]').hidden, 'staff sees assigned repair menu');
    ok(
        d.querySelector('[data-view="rooms"]').hidden &&
            d.querySelector('[data-view="settings"]').hidden &&
            d.querySelector('[data-view="dashboard"]').hidden,
        'staff cannot see unassigned menus',
    );
    ok(d.getElementById('btn-switch-dorm').hidden, 'staff does not see dorm card switch');
    let opened = false;
    app.api = async () => ({ dormitories: [app.currentDorm] });
    app.currentUser = { role: 'staff' };
    app.showAppLayout = () => {
        opened = true;
    };
    await app.loadDormitories();
    ok(opened, 'staff login enters assigned dorm directly');
    ok(
        !d.getElementById('batch-initial-water') && !d.getElementById('batch-initial-electric'),
        'batch room form omits initial meters',
    );
    app.rooms = [{ room_id: 1, initial_water_value: 12, initial_electric_value: 42 }];
    d.getElementById('edit-initial-water').value = 12;
    d.getElementById('edit-initial-electric').value = 42;
    ok(
        Object.keys(app.changedInitialReadings(1)).length === 0,
        'ordinary room edit does not reset meter baseline',
    );
    d.getElementById('edit-initial-water').value = 15;
    ok(app.changedInitialReadings(1).initial_water_meter === 15, 'individual initial meter change submitted');
    app.currentDorm = { dorm_id: 1, access_role: 'owner' };
    app.currentMeterType = 'electric';
    d.getElementById('meter-cycle-input').value = '2026-10';
    app.api = async () => ({
        meters: [
            {
                room_id: 1,
                room_number: '101',
                floor: 1,
                previous_value: 1,
                current_value: 2,
                photo_url: '/uploads/meters/101.jpg',
                submitted_by_tenant_id: 1,
                reading_id: 1,
            },
            {
                room_id: 2,
                room_number: '102',
                floor: 1,
                previous_value: 2,
                current_value: 3,
                photo_url: '/uploads/meters/102.jpg',
                submitted_by_tenant_id: 2,
                reading_id: 2,
            },
        ],
        permissions: [{ utility_type: 'electric', tenant_can_record: true }],
    });
    await app.loadMeters();
    ok(
        d.getElementById('meter-photo-preview-img').getAttribute('src').endsWith('101.jpg'),
        'first room photo selected',
    );
    const meterFields = d.querySelectorAll('#meters-tbody .meter-input');
    meterFields[0].focus();
    meterFields[1].focus();
    ok(
        app.selectedMeterRoom.room_id === 2 &&
            d.getElementById('meter-photo-preview-img').getAttribute('src').endsWith('102.jpg') &&
            d.querySelectorAll('#meters-tbody tr')[1].classList.contains('selected-meter'),
        'keyboard focus follows the next room photo and highlight',
    );
    app.currentMeterPhotoBase64 = 'draft for room 102';
    meterFields[1].dispatchEvent(new owner.w.FocusEvent('focus'));
    ok(
        app.currentMeterPhotoBase64 === 'draft for room 102',
        'refocusing the same room preserves its upload draft',
    );
    meterFields[0].focus();
    ok(
        app.selectedMeterRoom.room_id === 1 &&
            d.getElementById('meter-photo-preview-img').getAttribute('src').endsWith('101.jpg') &&
            !app.currentMeterPhotoBase64,
        'backward keyboard focus restores the previous room and clears another room upload',
    );
    const secondPhoto = app.meters[1].photo_url;
    app.meters[1].photo_url = null;
    meterFields[1].focus();
    ok(
        !d.getElementById('meter-photo-preview-img').getAttribute('src') &&
            d.getElementById('meter-photo-preview-wrap').style.display === 'block' &&
            d.getElementById('meter-photo-context').textContent.includes('102'),
        'focusing a room without a photo clears the previous room image',
    );
    app.meters[1].photo_url = secondPhoto;
    meterFields[0].focus();
    d.querySelectorAll('#meters-tbody tr')[1].click();
    ok(
        d.getElementById('meter-photo-preview-img').getAttribute('src').endsWith('102.jpg') &&
            d.getElementById('meter-photo-context').textContent.includes('102'),
        'switch room changes photo and context label',
    );
    ok(
        !d.getElementById('meter-photo-dropzone').nextElementSibling.hidden,
        'owner upload available for testing even when tenants record',
    );
    let photoOnlyRequest;
    app.currentMeterPhotoBase64 = 'data:image/png;base64,test';
    meterFields[1].value = '777';
    app.api = async (url, options) => {
        if (options?.method === 'POST') {
            photoOnlyRequest = JSON.parse(options.body);
            return { batch_id: 77, message: 'บันทึกรูปแล้ว' };
        }
        return {
            meters: app.meters.map((m) =>
                m.room_id === 2
                    ? {
                          ...m,
                          photo_url: '/uploads/meters/mobile-102.jpg',
                          photo_batch_id: 77,
                          current_value: 3,
                      }
                    : m,
            ),
        };
    };
    d.getElementById('save-meter-photo-only').click();
    await new Promise((resolve) => setImmediate(resolve));
    ok(
        photoOnlyRequest.room_id === 2 &&
            photoOnlyRequest.floor === 1 &&
            photoOnlyRequest.billing_month === '2026-10-01' &&
            !photoOnlyRequest.readings,
        'photo-only upload carries selected room and month without fabricated readings',
    );
    ok(
        meterFields[1].value === '777' &&
            d.getElementById('meter-photo-preview-img').getAttribute('src').endsWith('mobile-102.jpg') &&
            !app.currentMeterPhotoBase64,
        'refreshing saved mobile photo preserves desktop numeric draft',
    );
    app.currentMeterPhotoBase64 = 'old photo';
    d.getElementById('meter-floor-select').value = '1';
    app.api = async () => ({ meters: [], permissions: [] });
    await app.loadMeters();
    ok(
        app.currentMeterPhotoBase64 === null &&
            !d.getElementById('meter-photo-preview-img').getAttribute('src'),
        'floor reload clears stale upload and photo',
    );
    let paymentURL;
    app.api = async (url) => {
        paymentURL = url;
        return { payments: [] };
    };
    d.getElementById('payment-cycle-input').value = '2026-09';
    await app.loadPayments();
    ok(paymentURL.includes('billing_month=2026-09-01'), 'payment month is sent to API');
    app.api = async () => ({ invitation_url: 'https://test.example/account.html?token=sample' });
    await app.inviteStaff();
    const form = d.querySelector('dialog form');
    ok(
        form.querySelectorAll('input[type="checkbox"]').length === 13,
        'invitation asks all permissions before creating link',
    );
    form.querySelector('input[type="email"]').value = 'staff@example.com';
    form.querySelector('input[type="checkbox"]').checked = true;
    form.dispatchEvent(new owner.w.Event('submit', { cancelable: true }));
    await new Promise((resolve) => setImmediate(resolve));
    ok(
        form.hidden && d.querySelector('dialog input[readonly]'),
        'invite link is shown after chosen permissions',
    );
    app.repairs = [
        {
            issue_id: 1,
            room_number: '101',
            category: 'water',
            appointment_status: 'confirmed',
            scheduled_at: '2026-10-25T07:30:00Z',
            status: 'pending',
        },
    ];
    d.querySelector('.repair-calendar input').value = '2026-10';
    app.refreshRepairRequests = () => {};
    app.renderRepairCalendar();
    ok(d.querySelectorAll('.has-appointment').length === 1, 'confirmed appointment has red calendar marker');
    d.querySelector('.has-appointment').click();
    await new Promise((resolve) => setImmediate(resolve));
    ok(
        d.querySelector('.repair-calendar').textContent.includes('14:30'),
        'calendar detail uses 24-hour Bangkok time',
    );
    const invoice = owner.read('InvoiceGenerator').buildInvoiceHTML({
        billing_month: '2026-10-01',
        due_date: '2026-11-10',
        remarks: 'ให้ระบุเลขห้อง\nติดต่อสำนักงาน',
        items: [],
        dorm_name: '<script>evil</script>',
    });
    ok(
        !invoice.includes('1) ชำระภายในวันที่') &&
            invoice.includes('1) ให้ระบุเลขห้อง') &&
            invoice.includes('2) ติดต่อสำนักงาน'),
        'invoice remarks contain only owner-defined lines',
    );
    ok(!invoice.includes('<script>evil'), 'invoice escapes owner text');
    const liffHTML = fs.readFileSync(path.join(root, 'public/liff-app.html'), 'utf8');
    const inline = [...liffHTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    const tenant = page('liff-app.html', ['js/calendar.js', 'js/invoice.js']);
    new vm.Script(inline).runInContext(tenant.dom.getInternalVMContext());
    new vm.Script(fs.readFileSync(path.join(root, 'public/js/liff-features.js'), 'utf8')).runInContext(
        tenant.dom.getInternalVMContext(),
    );
    const liff = tenant.read('LiffApp');
    const td = tenant.w.document;
    liff.renderDocuments([
        {
            document_id: 3,
            requirement_id: 1,
            document_name: 'บัตรประชาชน',
            review_status: 'approved',
            storage_key: '/uploads/new.png',
        },
        {
            document_id: 2,
            requirement_id: 1,
            document_name: 'บัตรประชาชน',
            review_status: 'needs_correction',
            review_note: 'ภาพไม่ชัด',
            storage_key: '/uploads/old.png',
        },
    ]);
    ok(
        td.querySelectorAll('#prof-docs-container > .document-row').length === 1,
        'profile shows one latest document per requirement',
    );
    ok(
        td.querySelector('#prof-docs-container > .document-row').textContent.includes('ผ่านการตรวจสอบ'),
        'latest document status is Thai',
    );
    ok(
        td.querySelector('#prof-docs-container details').textContent.includes('ภาพไม่ชัด'),
        'old feedback preserved in collapsed history',
    );
    ok(
        !td.getElementById('tab-content-history') &&
            td.getElementById('tab-content-payment').contains(td.getElementById('payment-history-container')),
        'history merged into payment tab',
    );
    liff.renderPaymentHistory([
        { bill_id: 1, billing_month: '2026-10-01', payment_status: 'pending_verify', base_amount: 999 },
    ]);
    ok(
        td.querySelector('#payment-history-container').textContent.includes('รอตรวจสลิป') &&
            !td.querySelector('#payment-history-container').textContent.includes('999'),
        'payment list only shows month and accurate status',
    );
    liff.portalData = { meter_history: [] };
    liff.configureMeterPermissions({
        water_can_record: false,
        electric_can_record: true,
        water_billing_type: 'metered',
    });
    ok(
        td.getElementById('tenant-meter-utility').options.length === 1 &&
            td.getElementById('tenant-meter-utility').value === 'electric',
        'tenant sees only allowed meter utility',
    );
    ok(!td.querySelector('input#tenant-water-photo'), 'meter uses live camera instead of file picker');
    liff.configureMeterPermissions({ water_can_record: false, electric_can_record: false });
    ok(
        td.getElementById('tenant-meter-utility').closest('form').hidden,
        'meter form hidden when permission disabled',
    );
    liff.renderRepairHistory([
        {
            issue_id: 4,
            category: 'water',
            description: 'Leak',
            status: 'pending',
            scheduled_at: '2026-10-25T07:30:00Z',
        },
    ]);
    ok(td.querySelectorAll('#repairs-history-container > button').length === 1, 'repair is one compact row');
    liff.openRepairReason({ issue_id: 4 }, 'cancel');
    ok(td.querySelector('dialog textarea[required]'), 'cancellation requires a textarea reason');
    let stopped = 0;
    Object.defineProperty(tenant.w.navigator, 'mediaDevices', {
        value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => stopped++ }] }) },
    });
    tenant.w.HTMLMediaElement.prototype.play = async () => {};
    await liff.openMeterCamera();
    const camera = td.querySelector('dialog:has(video)');
    camera.close();
    ok(stopped === 1, 'closing camera releases camera stream');

    ok(
        !td.querySelector('.registered-banner') && !td.getElementById('meter-history-list'),
        'redundant registered banner and meter history removed',
    );
    ok(
        d.getElementById('account-menu').contains(d.getElementById('btn-logout')),
        'logout moved into account dropdown',
    );
    ok(d.getElementById('account-dorm-picker'), 'account dropdown includes dorm picker');
    const clockInput = d.createElement('input');
    d.body.append(clockInput);
    clockInput.value = '00:05';
    const clock = owner.w.DormUI.splitTime(clockInput);
    ok(
        clock.fields.length === 1 && clock.fields[0] === clockInput && clockInput.type === 'text',
        'time uses one compact field',
    );
    ok(clockInput.value === '00:05', 'compact time preserves midnight');
    clockInput.value = '1645';
    clockInput.dispatchEvent(new owner.w.Event('input'));
    ok(clockInput.value === '16:45', 'numeric time entry inserts the colon');
    clockInput.value = '23:59';
    ok(clockInput.checkValidity(), 'last valid minute is accepted');
    clockInput.value = '23:60';
    ok(!clockInput.checkValidity(), 'invalid minute cannot be submitted');
    clockInput.value = '9:5';
    clockInput.dispatchEvent(new owner.w.Event('blur'));
    ok(clockInput.value === '09:05', 'blur normalizes single digit hour and minute');
    clockInput.value = '09:30';
    ok(
        clockInput.value === '09:30' && !d.querySelector('.time-wheel'),
        'saved time repopulates the single field without old wheels',
    );
    ok(
        tenant.w.DormDates.month('2026-09-30T17:30:00Z') === '2026-10',
        'Bangkok month boundary stays in October',
    );
    const crop = tenant.w.DormDates.squareCrop(1920, 1080);
    ok(crop.size === 1080 && crop.sx === 420 && crop.sy === 0, 'camera crops landscape into centered square');
    liff.selectedMonth = '2026-10';
    liff.portalData = {
        meter_history: [
            {
                billing_month: '2026-10-01',
                utility_type: 'water',
                status: 'pending_review',
                current_value: 12,
            },
        ],
    };
    liff.selectedMeterUtility = 'water';
    liff.configureMeterPermissions({
        water_can_record: true,
        electric_can_record: true,
        water_billing_type: 'metered',
    });
    ok(
        td.getElementById('tenant-water-reading').disabled &&
            td.getElementById('meter-submission-state').textContent.includes('รอเจ้าของ'),
        'pending meter remains locked with status',
    );
    td.getElementById('tenant-meter-utility').value = 'electric';
    td.getElementById('tenant-meter-utility').dispatchEvent(new tenant.w.Event('change'));
    ok(!td.getElementById('tenant-water-reading').disabled, 'second utility stays available');
    liff.portalData.meter_history[0].status = 'confirmed';
    liff.selectedMeterUtility = 'water';
    liff.configureMeterPermissions({ water_can_record: true, water_billing_type: 'metered' });
    ok(
        td.getElementById('meter-submission-state').textContent.includes('จัดเก็บเรียบร้อย') &&
            td.getElementById('tenant-meter-camera').disabled,
        'confirmed month shows stored status',
    );
    liff.portalData.meter_history[0].status = 'needs_correction';
    liff.configureMeterPermissions({ water_can_record: true, water_billing_type: 'metered' });
    ok(!td.getElementById('tenant-water-reading').disabled, 'requested correction unlocks resubmission');
    let chart;
    tenant.w.Chart = function (element, config) {
        chart = config;
        this.destroy = () => {};
    };
    liff.renderUsageChart([
        { billing_month: '2026-10-01', utility_type: 'electric', status: 'confirmed', consumption_units: 15 },
        {
            billing_month: '2026-10-01',
            utility_type: 'water',
            status: 'pending_review',
            consumption_units: 999,
        },
    ]);
    ok(
        chart.data.labels[0] === '2026-10' &&
            chart.data.datasets[1].data[0] === 15 &&
            chart.data.datasets[0].data[0] === 0,
        'usage graph uses confirmed consumption only',
    );
    liff.renderAnnouncements([{ title: '<img src=x>', message: 'ราคาใหม่', effective_from: '2026-11-01' }]);
    ok(
        !td.querySelector('#price-announcements img') &&
            td.querySelector('#price-announcements').textContent.includes('<img src=x>'),
        'announcement content is escaped',
    );

    liff.portalData = {
        meter_history: [
            {
                room_id: 1,
                billing_month: '2026-10-01',
                utility_type: 'water',
                status: 'confirmed',
                current_value: 100,
            },
        ],
    };
    liff.configureMeterPermissions({ room_id: 2, water_can_record: true, water_billing_type: 'metered' });
    ok(
        !td.getElementById('tenant-water-reading').disabled,
        'old room meter does not lock the new room after a move',
    );

    ok(
        liff.displayDormName('อพาร์ทเมนท์์') === 'อพาร์ทเมนท์',
        'dorm title collapses duplicate thanthakhat mark',
    );
    ok(liff.displayDormName('หอพัก เมนท์') === 'หอพัก เมนท์', 'valid dorm title preserved');
    const olderBill = {
        bill_id: 21,
        billing_month: '2026-09-01',
        payment_status: 'unpaid',
        total_amount: 2000,
        room_number: '202',
    };
    const selectedBill = {
        bill_id: 22,
        billing_month: '2026-10-01',
        payment_status: 'unpaid',
        total_amount: 2500,
        room_number: '202',
    };
    liff.renderSlipUpload({ current_bill: null, payment_history: [olderBill] });
    ok(
        !td.getElementById('card-slip-upload').hidden && liff.paymentBill.bill_id === 21,
        'older unpaid invoice still allows slip upload when selected month has no invoice',
    );
    liff.paymentBillId = null;
    liff.renderSlipUpload({ current_bill: selectedBill, payment_history: [olderBill, selectedBill] });
    ok(
        liff.paymentBill.bill_id === 22 && td.getElementById('slip-bill-select').options.length === 2,
        'invoice selector initially chooses selected month and lists other unpaid bills',
    );
    liff.currentSlipBase64 = 'old draft';
    td.getElementById('slip-bill-select').value = '21';
    td.getElementById('slip-bill-select').dispatchEvent(new tenant.w.Event('change'));
    ok(liff.paymentBill.bill_id === 21 && !liff.currentSlipBase64, 'changing invoice clears old slip draft');
    let submitted;
    const oldCheckStatus = liff.checkStatus;
    liff.checkStatus = async () => {};
    liff.request = async (url, options) => {
        submitted = { url, body: JSON.parse(options.body) };
        return { json: async () => ({ message: 'sent' }) };
    };
    liff.currentSlipBase64 = 'data:image/png;base64,test';
    await liff.submitPaymentSlip({ preventDefault() {}, target: td.querySelector('#card-slip-upload form') });
    ok(
        submitted.url === '/api/liff/payments/submit' &&
            submitted.body.bill_id === 21 &&
            submitted.body.amount === 2000,
        'slip submits selected invoice rather than current-month bill',
    );
    ok(
        !liff.currentSlipBase64 &&
            !liff.paymentSubmitting &&
            !td.querySelector('#card-slip-upload button[type=submit]').disabled,
        'successful upload clears draft and releases submit lock',
    );
    liff.renderSlipUpload({
        current_bill: null,
        payment_history: [{ ...selectedBill, payment_status: 'pending_verify' }],
    });
    ok(
        !td.getElementById('card-slip-upload').hidden &&
            td.getElementById('slip-file-input').disabled &&
            td.getElementById('payment-upload-state').textContent.includes('รอเจ้าของตรวจสอบ'),
        'pending verification explains status and prevents repeat upload',
    );
    liff.renderSlipUpload({
        current_bill: null,
        payment_history: [{ ...selectedBill, payment_status: 'paid' }],
    });
    ok(
        !td.getElementById('card-slip-upload').hidden &&
            td.querySelector('#card-slip-upload button[type=submit]').disabled &&
            td.getElementById('payment-upload-state').textContent.includes('ไม่มีใบแจ้งหนี้ที่รอแนบ'),
        'paid bills do not accept duplicate proof',
    );
    liff.renderSlipUpload({ current_bill: null, payment_history: [] });
    ok(
        td.getElementById('payment-upload-state').textContent.includes('ยังไม่มีใบแจ้งหนี้'),
        'no invoice explains when upload becomes available',
    );
    liff.checkStatus = oldCheckStatus;

    ok(
        !td.getElementById('card-slip-upload').hidden && td.getElementById('slip-file-input').disabled,
        'upload card stays visible even before invoice is issued',
    );
    liff.renderSlipUpload({ current_bill: selectedBill, payment_history: [selectedBill] });
    ok(
        !td.getElementById('slip-file-input').disabled &&
            !td.querySelector('#card-slip-upload button[type=submit]').disabled,
        'unpaid invoice re-enables visible upload controls',
    );
    const repairFilter = d.getElementById('repair-state-filter');
    ok(
        ['pending', 'in_progress', 'done', 'cancelled', 'all'].every((s) =>
            [...repairFilter.options].some((o) => o.value === s),
        ),
        'repair filter includes all four statuses and all statuses',
    );
    let repairURL;
    app.api = async (url) => {
        repairURL = url;
        return {
            issues: [
                {
                    issue_id: 30,
                    room_number: '202',
                    tenant_name: 'Tenant',
                    category: 'water',
                    description: 'Completed visible test',
                    reported_at: '2026-10-26',
                    status: repairFilter.value,
                },
            ],
            all_active: [],
        };
    };
    repairFilter.value = 'done';
    await app.loadRepairs();
    ok(
        repairURL.endsWith('status=done') &&
            d.getElementById('repairs-tbody').textContent.includes('Completed visible test'),
        'completed repairs actually render when filtered',
    );
    repairFilter.value = 'cancelled';
    await app.loadRepairs();
    ok(
        repairURL.endsWith('status=cancelled') &&
            d.getElementById('repairs-tbody').textContent.includes('ยกเลิก'),
        'cancelled repairs actually render when filtered',
    );

    app.currentDorm = {
        dorm_id: 1,
        access_role: 'staff',
        permissions: { can_review_water: true, can_review_registrations: true },
    };
    app.currentMeterType = 'electric';
    app.applyPermissions();
    ok(
        app.currentMeterType === 'water' &&
            !d.getElementById('btn-meter-water').hidden &&
            d.getElementById('btn-meter-electric').hidden,
        'water-only reviewer starts on permitted water utility',
    );
    app.meterPermissions = [];
    app.updateMeterControls();
    ok(
        app.canSaveCurrentMeter() &&
            !d.querySelector('#view-meters button[onclick*="saveAllMeters"]').disabled,
        'water reviewer can use save button',
    );
    app.currentDorm.permissions = { can_review_electric: true };
    app.applyPermissions();
    app.updateMeterControls();
    ok(
        app.currentMeterType === 'electric' && app.canSaveCurrentMeter(),
        'electric-only reviewer can save after switching from water account',
    );
    app.currentDorm.permissions = { can_capture_water: true };
    app.applyPermissions();
    app.updateMeterControls();
    ok(
        !app.canSaveCurrentMeter() &&
            d.querySelector('#view-meters button[onclick*="saveAllMeters"]').disabled,
        'capture-only staff cannot submit readings',
    );
    app.currentDorm.permissions = { can_review_water: true };
    app.applyPermissions();
    app.updateMeterControls();
    app.api = realOwnerAPI;
    let meterRequests = 0;
    const meterToasts = [];
    app.showToast = (message) => meterToasts.push(message);
    owner.w.fetch = async () => {
        meterRequests++;
        return { ok: false, json: async () => ({ error: 'Meter save denied test' }) };
    };
    d.getElementById('meters-tbody').innerHTML =
        '<tr><td><input class="meter-input" data-room-id="99" data-room-number="Test" data-prev="0" value="1"></td></tr>';
    app.meters = [{ room_id: 99, room_number: 'Test', previous_value: 0 }];
    app.currentMeterPhotoBase64 = 'test photo';
    d.getElementById('meter-photo-scope').value = 'floor';
    d.getElementById('meter-floor-select').innerHTML = '<option value="1">ชั้น 1</option>';
    d.getElementById('meter-cycle-input').value = '2026-10';
    await app.saveAllMeters();
    ok(
        meterRequests === 1 && meterToasts.length === 1 && meterToasts[0].includes('Meter save denied test'),
        'one failed meter save shows one error rather than duplicate toasts',
    );
    app.rooms = Array.from({ length: 31 }, (_, i) => ({
        room_id: i + 1,
        room_number: String(101 + i),
        floor: i % 2 ? 2 : 1,
        status: i % 3 ? 'vacant' : 'occupied',
        equipment: [],
    }));
    d.getElementById('room-floor-filter').innerHTML =
        '<option value="all">ทุกชั้น</option><option value="1">ชั้น 1</option>';
    d.getElementById('room-floor-filter').value = 'all';
    d.getElementById('room-status-filter').value = 'all';
    d.getElementById('room-page-size').value = '10';
    app.filterRooms();
    ok(d.querySelectorAll('#rooms-tbody .room-summary-card').length === 10, 'room page size defaults to ten');
    app.roomPage = 4;
    app.filterRooms(false);
    ok(
        d.querySelectorAll('#rooms-tbody .room-summary-card').length === 1 &&
            d.getElementById('room-page-next').disabled,
        'last page clamps to remaining rows',
    );
    d.getElementById('room-page-size').value = '25';
    app.filterRooms();
    ok(
        app.roomPage === 1 && d.querySelectorAll('#rooms-tbody .room-summary-card').length === 25,
        'page-size change resets page',
    );
    d.getElementById('room-floor-filter').value = '1';
    app.filterRooms();
    ok(
        d.querySelectorAll('#rooms-tbody .room-summary-card').length === 16 &&
            d.getElementById('room-page-summary').textContent.includes('16'),
        'floor filtering happens before pagination',
    );
    d.getElementById('room-page-size').value = '10';
    d.getElementById('room-status-filter').value = 'occupied';
    app.filterRooms();
    ok(
        d.querySelectorAll('#rooms-tbody .room-summary-card').length === 6,
        'floor and status filters combine',
    );
    d.getElementById('room-floor-filter').value = 'all';
    d.getElementById('room-status-filter').value = 'all';
    d.getElementById('room-page-size').value = '100';
    app.filterRooms();
    ok(
        d.querySelectorAll('#rooms-tbody .room-summary-card').length === 31,
        'one hundred option shows all remaining rooms',
    );
    const invoiceData = {
        dorm_name: 'ทดสอบ',
        room_number: '202',
        floor: 2,
        room_type_name: 'ห้องแอร์',
        tenant_name: 'ผู้เช่า',
        billing_month: '2026-11-01',
        issued_at: '2026-10-26',
        due_date: '2026-12-10',
        base_amount: 3600,
        late_fee_amount: 28,
        total_amount: 3628,
        promptpay_id: '0812345678',
        remarks: 'ระบุเลขห้อง',
        items: [
            { item_name: 'ค่าเช่าห้องพัก', quantity: 1, unit_price: 3500, amount: 3500 },
            {
                item_name: 'ค่าไฟฟ้า',
                previous_value: 1000,
                current_value: 1010,
                quantity: 10,
                unit_price: 8,
                amount: 80,
            },
            {
                item_name: 'ค่าน้ำประปา',
                previous_value: 155,
                current_value: 156,
                quantity: 1,
                unit_price: 20,
                amount: 20,
            },
        ],
    };
    const preview = new JSDOM(owner.read('InvoiceGenerator').buildInvoiceHTML(invoiceData));
    ok(
        preview.window.document.querySelectorAll('tbody tr').length === 4,
        'invoice renders actual items and late fee',
    );
    ok(
        preview.window.document.body.textContent.includes('10/12/2569') &&
            preview.window.document.body.textContent.includes('3,628.00'),
        'invoice date and total follow supplied sample',
    );
    ok(
        !!preview.window.document.getElementById('invoice-paper-target') &&
            !!preview.window.document.getElementById('invoice-qr-canvas-holder'),
        'download and QR targets preserved',
    );
    preview.window.close();
    const extraPreview = new JSDOM(
        owner.read('InvoiceGenerator').buildInvoiceHTML({
            ...invoiceData,
            late_fee_amount: 0,
            items: [
                ...invoiceData.items,
                { item_name: 'ค่าตู้เย็น', quantity: 1, unit_price: 100, amount: 100 },
            ],
        }),
    );
    ok(
        extraPreview.window.document.querySelectorAll('tbody tr').length === 4 &&
            extraPreview.window.document.body.textContent.includes('ค่าตู้เย็น'),
        'invoice does not omit extra fee items',
    );
    extraPreview.window.close();
    app.rooms = [
        {
            room_id: 101,
            room_number: '101',
            equipment: [{ equipment_id: 12, name: 'ฝักบัว', category_name: 'ห้องน้ำ', quantity: 1 }],
        },
    ];
    d.getElementById('edit-room-id').value = '101';
    app.populateAmenitiesCheckboxes('edit-amenities-checkboxes');
    ok(
        app.collectEquipment('edit-amenities-checkboxes')[0].equipment_id === 12,
        'equipment editor preserves identity',
    );
    ok(
        app.collectEquipment('edit-amenities-checkboxes')[0].category_name === 'ห้องน้ำ',
        'equipment editor retains owner category',
    );
    ok(d.getElementById('change-price-effective-month').type === 'date', 'room price accepts day/month/year');
    ok(!d.getElementById('change-price-apply-existing'), 'obsolete existing-tenant price switch removed');
    ok(!d.getElementById('policy-registration_hold_days'), 'obsolete hold setting removed');
    app.repairs = [{ issue_id: 999, status: 'pending' }];
    app.openRepairModal(999);
    d.getElementById('repair-status-select').value = 'done';
    let sentCompletion = false;
    const previousAPI = app.api;
    app.api = async () => {
        sentCompletion = true;
        return {};
    };
    await app.submitUpdateRepair();
    ok(sentCompletion, 'owner requests tenant completion without taking an after-photo');
    app.api = previousAPI;
    const oldTenantStatus = liff.checkStatus;
    liff.checkStatus = async () => {};
    new vm.Script(fs.readFileSync(path.join(root, 'public/js/equipment-liff.js'), 'utf8')).runInContext(
        tenant.dom.getInternalVMContext(),
    );
    liff.portalData = {
        equipment: [
            { room_equipment_id: 1, equipment_name: 'ฝักบัว', category_name: 'ห้องน้ำ' },
            { room_equipment_id: 2, equipment_name: 'หลอดไฟ', category_name: 'ไฟฟ้า' },
        ],
        bank_accounts: [],
    };
    await liff.checkStatus();
    const cat = td.getElementById('repair-category'),
        eq = td.getElementById('repair-equipment');
    ok(cat.options.length === 3, 'tenant categories derive from own equipment');
    cat.value = 'ห้องน้ำ';
    cat.dispatchEvent(new tenant.w.Event('change'));
    ok(eq.options.length === 2 && eq.options[1].text === 'ฝักบัว', 'category filters equipment');
    ok(
        !eq.multiple && td.getElementById('repair-photo').required,
        'single selection and before-photo required',
    );
    liff.checkStatus = oldTenantStatus;
    owner.dom.window.close();
    tenant.dom.window.close();
    console.log('Bugfix DOM workflows: ' + checks + ' checks passed.');
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
