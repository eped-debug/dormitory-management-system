'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
function fixture(rows, { floor = 'all', photo = null } = {}) {
    const messages = [],
        calls = [];
    let reloads = 0;
    const inputs = rows.map((r) => ({
        value: String(r.current_value),
        getAttribute: (k) =>
            ({
                'data-room-id': String(r.room_id),
                'data-room-number': r.room_number,
                'data-prev': String(r.previous_value),
            })[k],
    }));
    const elements = {
        'meter-cycle-input': { value: '2026-10' },
        'meter-floor-select': { value: floor },
        'meter-photo-file-input': { value: 'selected' },
    };
    const context = vm.createContext({
        localStorage: { getItem: () => null },
        window: { addEventListener() {} },
        console,
        document: { getElementById: (id) => elements[id], querySelectorAll: () => inputs },
    });
    vm.runInContext(source + '\nglobalThis.testApp=App;', context);
    const app = context.testApp;
    app.currentDorm = { dorm_id: 1 };
    app.currentMeterType = 'water';
    app.meters = rows;
    app.currentMeterPhotoBase64 = photo;
    app.showToast = (message, type) => messages.push({ message, type });
    app.api = async (url, options) => {
        calls.push({ url, method: options.method, body: JSON.parse(options.body) });
    };
    app.loadMeters = async () => {
        reloads++;
    };
    return { app, calls, messages, reloads: () => reloads };
}
const tenant = {
    room_id: 1,
    room_number: '101',
    previous_value: 155,
    current_value: 156,
    submitted_by_tenant_id: 7,
    reading_id: 9,
    reading_status: 'pending_review',
    photo_url: '/uploads/meters/existing.jpg',
};
const manual = { room_id: 2, room_number: '102', previous_value: 10, current_value: 11 };
async function main() {
    let count = 0;
    let f = fixture([tenant]);
    await f.app.saveAllMeters();
    assert.equal(f.calls[0].url, '/api/meters/9/review');
    assert.equal(f.calls[0].method, 'PUT');
    assert.equal(f.calls[0].body.current_value, 156);
    assert.equal(f.calls.length, 1);
    assert.equal(f.reloads(), 1);
    count++;
    f = fixture([manual]);
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 0);
    assert.match(f.messages[0].message, /แนบรูป/);
    count++;
    f = fixture([manual], { photo: 'image' });
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 0);
    assert.match(f.messages[0].message, /เลือกชั้น/);
    count++;
    f = fixture([manual], { floor: '1', photo: 'image' });
    await f.app.saveAllMeters();
    assert.equal(f.calls[0].method, 'POST');
    assert.equal(f.calls[0].body.floor, 1);
    assert.equal(f.calls[0].body.photo_base64, 'image');
    count++;
    f = fixture([{ ...tenant, reading_status: 'confirmed' }]);
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 0);
    assert.match(f.messages[0].message, /ยืนยันแล้ว/);
    count++;
    f = fixture([tenant, manual]);
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 0);
    count++;
    f = fixture([{ ...tenant, current_value: 154 }]);
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 0);
    assert.match(f.messages[0].message, /ไม่น้อยกว่า/);
    count++;
    f = fixture([tenant, { ...tenant, room_id: 2, room_number: '102', reading_id: 10 }]);
    f.app.api = async (url) => {
        if (url.includes('/10/')) throw Error('ไม่ได้รับสิทธิ์');
    };
    await f.app.saveAllMeters();
    assert.equal(f.reloads(), 0);
    assert.equal(f.messages.at(-1).type, 'error');
    assert.match(f.messages.at(-1).message, /บันทึกแล้ว 1 ห้อง.*102/);
    count++;
    f = fixture([{ ...manual, photo_batch_id: 77 }], { floor: '1' });
    await f.app.saveAllMeters();
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].body.readings[0].photo_batch_id, 77);
    assert.ok(!f.calls[0].body.photo_base64);
    assert.equal(f.reloads(), 1);
    count++;
    console.log('Meter save UI regression: ' + count + ' scenarios passed.');
}
main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
