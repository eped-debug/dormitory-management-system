/* Additional controls for the new scope; values shown with textContent. */
(() => {
    const field = (id, label, type = 'text') => {
        const wrap = document.createElement('label');
        wrap.className = 'form-label';
        wrap.textContent = label;
        const input = document.createElement('input');
        input.id = id;
        input.type = type === 'time' ? 'text' : type;
        if (type === 'time') {
            input.placeholder = 'HH:mm เช่น 14:30';
            input.pattern = '([01][0-9]|2[0-3]):[0-5][0-9]';
            input.inputMode = 'numeric';
        }
        input.className = 'form-control';
        wrap.appendChild(input);
        return wrap;
    };
    const address = document.getElementById('wiz-dorm-address');
    for (const [key, label] of [
        ['province', 'จังหวัด'],
        ['district', 'อำเภอ/เขต'],
        ['subdistrict', 'ตำบล/แขวง'],
        ['postal_code', 'รหัสไปรษณีย์ 5 หลัก'],
    ])
        address.parentElement.appendChild(field('wiz-' + key, label));
    for (const [key, label] of [
        ['province', 'จังหวัด'],
        ['district', 'อำเภอ/เขต'],
        ['subdistrict', 'ตำบล/แขวง'],
        ['postal_code', 'รหัสไปรษณีย์ 5 หลัก'],
    ])
        document.getElementById('set-dorm-address').parentElement.appendChild(field('set-' + key, label));
    const oldApi = App.api;
    const choose = (title, rows, label) =>
        new Promise((resolve) => {
            const dialog = document.createElement('dialog');
            dialog.style.cssText = 'padding:24px;border:1px solid #ddd;border-radius:12px;max-width:440px';
            const h = document.createElement('h3');
            h.textContent = title;
            dialog.appendChild(h);
            const select = document.createElement('select');
            select.className = 'form-control';
            for (const row of rows) {
                const o = document.createElement('option');
                o.value = row.id;
                o.textContent = label(row);
                select.appendChild(o);
            }
            dialog.appendChild(select);
            for (const [text, ok] of [
                ['เลือก', true],
                ['ยกเลิก', false],
            ]) {
                const btn = document.createElement('button');
                btn.className = 'btn';
                btn.textContent = text;
                btn.onclick = () => {
                    resolve(ok ? select.value : null);
                    dialog.close();
                    dialog.remove();
                };
                dialog.appendChild(btn);
            }
            dialog.addEventListener('cancel', () => {
                resolve(null);
                dialog.remove();
            });
            document.body.appendChild(dialog);
            dialog.showModal();
        });
    App.api = async function (url, options = {}) {
        if (url === '/api/dormitories/wizard' && options.body) {
            const body = JSON.parse(options.body);
            for (const key of ['province', 'district', 'subdistrict', 'postal_code'])
                body[key] = document.getElementById('wiz-' + key).value.trim();
            options = { ...options, body: JSON.stringify(body) };
        }
        if (/^\/api\/dormitories\/\d+\/settings$/.test(url) && options.body) {
            const body = JSON.parse(options.body);
            for (const key of ['province', 'district', 'subdistrict', 'postal_code'])
                body[key] = document.getElementById('set-' + key).value.trim();
            options = { ...options, body: JSON.stringify(body) };
        }
        return oldApi.call(this, url, options);
    };
    const settings = document.getElementById('view-settings');
    const panel = document.createElement('div');
    panel.className = 'panel-card';
    panel.style.padding = '24px';
    const heading = document.createElement('h3');
    heading.textContent = 'นโยบายและการแจ้งเตือน';
    panel.appendChild(heading);
    for (const [key, label] of [
        ['staff_invitation_valid_days', 'อายุคำเชิญเจ้าหน้าที่ (วัน)'],
        ['price_notice_days', 'แจ้งปรับราคาล่วงหน้า (วัน)'],
    ])
        panel.appendChild(field('policy-' + key, label, 'number'));
    const button = (label, callback, parent = panel) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline';
        btn.style.margin = '8px';
        btn.textContent = label;
        btn.onclick = () =>
            Promise.resolve()
                .then(callback)
                .catch((e) => App.showToast(e.message, 'error'));
        parent.appendChild(btn);
        return btn;
    };
    const base = () => '/api/dormitories/' + App.currentDorm.dorm_id;
    App.copyLiffLink = async function () {
        const info = await this.api('/api/liff/dorm-info/' + this.currentDorm.dorm_id);
        if (!info.ready) throw new Error('กรุณาเชื่อมต่อ LINE ให้ครบผ่านตัวช่วยก่อน');
        await navigator.clipboard.writeText(
            'https://liff.line.me/' + info.liff_id + '?dorm_id=' + this.currentDorm.dorm_id,
        );
        this.showToast('คัดลอกลิงก์ลงทะเบียนแล้ว', 'success');
    };
    button('บันทึกนโยบาย', async () => {
        const body = {};
        for (const key of ['staff_invitation_valid_days', 'price_notice_days'])
            body[key] = Number(document.getElementById('policy-' + key).value);
        const result = await App.api(base() + '/policies', { method: 'PUT', body: JSON.stringify(body) });
        App.showToast(result.message, 'success');
    });
    button('กำหนดค่าปรับสำหรับบิลใหม่', async () => {
        const choice = await DormUI.prompt('รูปแบบค่าปรับ: 1 = รายวัน, 2 = รายสัปดาห์, 3 = ทุก 30 วัน', '1');
        if (!choice) return;
        const penalty_type = { 1: 'daily', 2: 'weekly', 3: 'monthly' }[choice];
        if (!penalty_type) throw new Error('เลือกรูปแบบ 1, 2 หรือ 3');
        const rate = await DormUI.prompt('อัตราค่าปรับ (บาท)');
        if (rate === null) return;
        const grace = await DormUI.prompt('จำนวนวันผ่อนผัน', '0');
        if (grace === null) return;
        const effective_from = await DormUI.prompt('วันที่เริ่มใช้ YYYY-MM-DD');
        if (!effective_from) return;
        const reason = await DormUI.prompt('เหตุผล');
        if (!reason) return;
        const result = await App.api(base() + '/penalty-policies', {
            method: 'POST',
            body: JSON.stringify({
                penalty_type,
                penalty_rate: Number(rate),
                grace_period_days: Number(grace),
                effective_from,
                reason,
            }),
        });
        App.showToast(result.message, 'success');
    });
    const logs = document.createElement('div');
    panel.appendChild(logs);
    button('ดูผลการส่ง LINE', async () => {
        const data = await App.api(base() + '/notifications');
        logs.replaceChildren();
        for (const n of data.notifications) {
            const p = document.createElement('p');
            p.textContent =
                '#' +
                n.notification_id +
                ' ' +
                n.notification_type +
                ' • ' +
                n.status +
                ' • ' +
                (n.error_message || '');
            logs.appendChild(p);
            if (n.status === 'failed')
                button(
                    'ลองส่งอีกครั้ง',
                    async () => {
                        const result = await App.api(
                            base() + '/notifications/' + n.notification_id + '/retry',
                            { method: 'POST', body: '{}' },
                        );
                        App.showToast(result.message, 'success');
                    },
                    p,
                );
        }
    });
    button('เพิ่มค่าใช้จ่ายรายเดือน', async () => {
        const charge_name = await DormUI.prompt('ชื่อค่าใช้จ่าย เช่น ค่าบำรุงรักษา / ค่าที่จอดรถ');
        if (!charge_name) return;
        const amount = await DormUI.prompt('จำนวนเงินต่อเดือน (บาท)');
        if (amount === null) return;
        const month = await DormUI.prompt('วันที่เริ่มมีผล YYYY-MM-DD');
        if (!month) return;
        const result = await App.api(base() + '/charge-types', {
            method: 'POST',
            body: JSON.stringify({
                charge_name,
                charge_code: 'custom_' + Date.now(),
                amount: Number(amount),
                effective_from: month,
            }),
        });
        App.showToast(result.message, 'success');
    });
    const meterPolicy = document.createElement('div');
    meterPolicy.innerHTML =
        '<h4>สิทธิ์ผู้เช่าจดมิเตอร์</h4><label><input type="checkbox" id="allow-tenant-water"> น้ำประปา</label> <label><input type="checkbox" id="allow-tenant-electric"> ไฟฟ้า</label>';
    panel.appendChild(meterPolicy);
    button('บันทึกสิทธิ์จดมิเตอร์', async () => {
        const r = await App.api(base() + '/meter-permissions', {
            method: 'PUT',
            body: JSON.stringify({
                water: document.getElementById('allow-tenant-water').checked,
                electric: document.getElementById('allow-tenant-electric').checked,
            }),
        });
        App.showToast(r.message, 'success');
    });
    button('ประกาศปรับราคา', async () => {
        const title = await DormUI.prompt('หัวข้อประกาศ');
        if (!title) return;
        const message = await DormUI.prompt('รายละเอียด');
        if (!message) return;
        const effective_from = await DormUI.prompt('วันที่มีผล YYYY-MM-DD');
        if (!effective_from) return;
        const result = await App.api(base() + '/announcements', {
            method: 'POST',
            body: JSON.stringify({ title, message, effective_from }),
        });
        App.showToast(result.message, 'success');
    });
    const hint = document.createElement('p');
    hint.textContent =
        'ใช้ตัวช่วย “เชื่อมต่อ LINE OA ของหอพักนี้” เพื่อบันทึกและตรวจ OA / LIFF แยกหอพัก โดยไม่ต้องแก้ไฟล์ระบบ';
    panel.appendChild(hint);
    for (const prefix of ['wiz', 'set']) {
        const input = document.getElementById(prefix + '-line-liff-id');
        if (input) {
            input.disabled = true;
            input.placeholder = 'ตั้ง LIFF_ID ใน .env';
            input.value = '';
        }
    }
    settings.appendChild(panel);
    const oldSettings = App.loadSettings;
    App.loadSettings = async function () {
        await oldSettings.call(this);
        const data = await this.api(base());
        for (const key of ['staff_invitation_valid_days', 'price_notice_days'])
            document.getElementById('policy-' + key).value = data.dormitory.settings[key] ?? '';
        for (const key of ['province', 'district', 'subdistrict', 'postal_code'])
            document.getElementById('set-' + key).value = data.dormitory[key] || '';

        for (const type of ['water', 'electric'])
            document.getElementById('allow-tenant-' + type).checked =
                !!data.dormitory.meter_permissions?.find((p) => p.utility_type === type)?.tenant_can_record;
    };
    const staff = document.getElementById('view-staff');
    button(
        'สร้างลิงก์ตั้งรหัสผ่านเจ้าหน้าที่',
        async () => {
            const data = await App.api(base() + '/staff');
            const chosen = await choose(
                'เลือกเจ้าหน้าที่',
                (data.staff || []).map((s) => ({ ...s, id: s.membership_id })),
                (s) => s.full_name + ' ' + s.email,
            );
            if (!chosen) return;
            const result = await App.api(base() + '/staff/' + chosen + '/reset-password', {
                method: 'POST',
                body: '{}',
            });
            await DormUI.prompt('คัดลอกลิงก์ให้เจ้าหน้าที่', result.reset_url);
        },
        staff,
    );
    const repairs = document.getElementById('view-repairs');
    const requests = document.createElement('div');
    requests.id = 'repair-requests';
    requests.className = 'panel-card';
    repairs.appendChild(requests);
    const requestButton = button(
        'ดูคำขอเลื่อนนัดและยกเลิก',
        async () => {
            const result = await App.api(base() + '/issue-requests');
            App.renderRepairRequests(result.requests || []);
        },
        repairs,
    );
    const requestNode = (tag, text, parent) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        parent?.append(el);
        return el;
    };
    App.renderRepairRequests = function (rows) {
        requests.replaceChildren();
        requests.classList.add('repair-request-panel');
        const header = requestNode('div', undefined, requests);
        header.className = 'panel-header';
        const title = requestNode('div', undefined, header);
        title.className = 'panel-title';
        requestNode('span', 'event_repeat', title).className = 'material-symbols-outlined';
        requestNode('h3', 'คำขอเลื่อนนัดและยกเลิก', title);
        requestNode('span', rows.length + ' รายการ', header).className = 'badge badge-warning';
        const list = requestNode('div', undefined, requests);
        list.className = 'repair-request-list';
        if (!rows.length) requestNode('p', 'ไม่มีคำขอที่รอพิจารณา', list).className = 'repair-request-empty';
        for (const row of rows) {
            const card = requestNode('article', undefined, list);
            card.className = 'repair-request-card';
            const heading = requestNode('div', undefined, card);
            heading.className = 'repair-request-heading';
            requestNode(
                'span',
                row.action === 'issue.cancel_requested' ? 'cancel' : 'event_repeat',
                heading,
            ).className = 'material-symbols-outlined';
            const info = requestNode('div', undefined, heading);
            requestNode(
                'h4',
                (row.action === 'issue.cancel_requested' ? 'ขอยกเลิกการซ่อม' : 'ขอเลื่อนนัด') +
                    ' · ห้อง ' +
                    row.room_number,
                info,
            );
            requestNode('small', 'รอเจ้าหน้าที่พิจารณา', info);
            requestNode('p', row.reason || 'ไม่ระบุเหตุผล', card).className = 'repair-request-reason';
            const actions = requestNode('div', undefined, card);
            actions.className = 'workflow-actions';
            if (row.action === 'appointment.reschedule')
                button('จัดนัดหมายใหม่', () => App.openRepairModal(row.issue_id), actions).classList.add(
                    'btn-primary',
                );
            if (row.action === 'issue.cancel_requested')
                for (const [label, decision] of [
                    ['อนุมัติยกเลิก', 'approve'],
                    ['ไม่อนุมัติ', 'reject'],
                ])
                    button(
                        label,
                        async () => {
                            const reason = await DormUI.prompt('เหตุผลประกอบผลพิจารณา');
                            if (!reason?.trim()) return;
                            const response = await App.api(
                                '/api/issues/' + row.target_id + '/cancel-request-review',
                                {
                                    method: 'POST',
                                    body: JSON.stringify({ decision, reason }),
                                },
                            );
                            App.showToast(response.message, 'success');
                            await App.loadRepairs();
                            requestButton.click();
                        },
                        actions,
                    );
        }
    };
    App.renderRepairRequests([]);
    App.refreshRepairRequests = () => requestButton.click();
    const oldUpdate = App.submitUpdateRepair;
    const oldOpenRepair = App.openRepairModal;
    App.openRepairModal = function (id) {
        oldOpenRepair.call(this, id);
        const issue = this.repairs.find((i) => i.issue_id === id);
        let note = document.getElementById('appointment-result');
        if (!note) {
            note = document.createElement('p');
            note.id = 'appointment-result';
            document.getElementById('repair-photo-box').after(note);
        }
        note.textContent = issue.scheduled_at
            ? 'นัดล่าสุด ' +
              new Date(issue.scheduled_at).toLocaleString('th-TH', { hour12: false }) +
              ' • ' +
              ({
                  pending: 'รอยืนยัน',
                  confirmed: 'ผู้เช่ายืนยันแล้ว',
                  cancelled: 'ขอเลื่อน/ยกเลิก',
                  completed: 'เสร็จสิ้น',
                  superseded: 'มีนัดใหม่',
              }[issue.appointment_status] || issue.appointment_status) +
              (issue.appointment_note ? ' • ' + issue.appointment_note : '')
            : 'ยังไม่มีนัดหมาย';
        document.getElementById('repair-appointment-input').value = '';
    };
    App.submitUpdateRepair = async function () {
        if (document.getElementById('repair-status-select').value === 'cancelled') {
            const reason = await DormUI.prompt('เหตุผลปฏิเสธหรือยกเลิกการซ่อม');
            if (!reason) return;
            const id = document.getElementById('repair-edit-id').value;
            await this.api('/api/issues/' + id, {
                method: 'PUT',
                body: JSON.stringify({ status: 'cancelled', reason }),
            });
            this.closeModal('modal-repair-details');
            await this.loadRepairs();
            return;
        }
        await oldUpdate.call(this);
    };
    const tenantView = document.getElementById('view-tenants');
    button(
        'ย้ายห้องผู้เช่า',
        async () => {
            const tenants = await App.api(base() + '/tenants');
            const tenancy = await choose(
                'เลือกผู้เช่า',
                tenants.tenants.map((t) => ({ ...t, id: t.tenancy_id })),
                (t) => t.full_name + ' ห้อง ' + t.room_number,
            );
            if (!tenancy) return;
            const rooms = await App.api(base() + '/rooms');
            const room = await choose(
                'เลือกห้องปลายทาง',
                rooms.rooms.filter((r) => r.status === 'vacant').map((r) => ({ ...r, id: r.room_id })),
                (r) => 'ห้อง ' + r.room_number + ' ชั้น ' + r.floor,
            );
            if (!room) return;
            const result = await App.api('/api/tenancies/' + tenancy + '/move', {
                method: 'POST',
                body: JSON.stringify({ room_id: Number(room) }),
            });
            App.showToast(result.message, 'success');
            await App.loadTenants();
        },
        tenantView,
    );
})();
