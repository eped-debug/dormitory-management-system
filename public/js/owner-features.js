/* Owner workflows: permission-aware navigation, meter evidence and appointment calendar. */
(() => {
    const $ = (id) => document.getElementById(id);
    const node = (tag, text, parent) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (parent) parent.append(el);
        return el;
    };
    const button = (text, callback, parent) => {
        const el = node('button', text, parent);
        el.type = 'button';
        el.className = 'btn btn-outline';
        el.onclick = () =>
            Promise.resolve()
                .then(callback)
                .catch((e) => App.showToast(e.message, 'error'));
        return el;
    };
    const dialog = (title) => {
        const el = node('dialog');
        el.className = 'workflow-dialog';
        node('h3', title, el);
        const close = button(
            'ปิด',
            () => {
                el.close();
                el.remove();
            },
            el,
        );
        close.classList.add('dialog-close');
        el.addEventListener('close', () => el.remove());
        document.body.append(el);
        el.showModal();
        return el;
    };
    const permissionNames = {
        can_manage_rooms: 'จัดการห้องพัก',
        can_review_registrations: 'ตรวจการลงทะเบียน',
        can_manage_tenancies: 'จัดการผู้เช่า',
        can_capture_water: 'ถ่ายภาพมิเตอร์น้ำ',
        can_capture_electric: 'ถ่ายภาพมิเตอร์ไฟ',
        can_record_water: 'จดมิเตอร์น้ำ',
        can_record_electric: 'จดมิเตอร์ไฟ',
        can_review_water: 'ตรวจและบันทึกมิเตอร์น้ำ',
        can_review_electric: 'ตรวจและบันทึกมิเตอร์ไฟ',
        can_manage_bills: 'จัดการบิล',
        can_verify_payments: 'ตรวจการชำระเงิน',
        can_manage_repairs: 'จัดการแจ้งซ่อม',
        can_send_notifications: 'ส่งข้อความ LINE',
    };
    App.applyPermissions = function () {
        const owner = this.currentDorm?.access_role === 'owner';
        const p = this.currentDorm?.permissions || {};
        const map = {
            dashboard: false,
            rooms: p.can_manage_rooms,
            tenants: p.can_manage_tenancies || p.can_review_registrations,
            meters: ['water', 'electric'].some(
                (t) => p['can_record_' + t] || p['can_review_' + t] || p['can_capture_' + t],
            ),
            invoices: p.can_manage_bills || p.can_send_notifications,
            repairs: p.can_manage_repairs,
            payments: p.can_verify_payments,
            staff: false,
            settings: false,
        };
        this.allowedViews = Object.keys(map).filter((v) => owner || map[v]);
        document
            .querySelectorAll('.sidebar .nav-item[data-view]')
            .forEach((el) => (el.hidden = !this.allowedViews.includes(el.dataset.view)));
        $('btn-switch-dorm').hidden = !owner;
        for (const [id, permission] of [
            ['tab-active-tenants', 'can_manage_tenancies'],
            ['tab-pending-tenants', 'can_review_registrations'],
        ])
            $(id).hidden = !owner && !p[permission];
        if (!owner && !p.can_manage_tenancies && p.can_review_registrations) this.switchTenantTab('pending');
        {
            const controls = document.querySelectorAll('#view-invoices button, #modal-invoice-view button');
            controls.forEach((el) => {
                const action = el.getAttribute('onclick') || '';
                if (/generate/i.test(action)) el.hidden = !owner && !p.can_manage_bills;
                if (/send.*line/i.test(action)) el.hidden = !owner && !p.can_send_notifications;
            });
        }
        document.querySelectorAll('#view-rooms button[onclick]').forEach((el) => {
            if (/openRoomTypesModal|openCommonRatesModal/.test(el.getAttribute('onclick')))
                el.hidden = !owner;
        });
        // Meter utility selection respects each assigned permission.
        for (const [type, id] of [
            ['water', 'btn-meter-water'],
            ['electric', 'btn-meter-electric'],
        ]) {
            if ($(id))
                $(id).hidden =
                    !owner && !['record', 'review', 'capture'].some((a) => p['can_' + a + '_' + type]);
        }
        const allowedMeters = ['electric', 'water'].filter(
            (type) =>
                owner || ['capture', 'record', 'review'].some((action) => p['can_' + action + '_' + type]),
        );
        if (!allowedMeters.includes(this.currentMeterType))
            this.currentMeterType = allowedMeters[0] || 'electric';
        for (const type of ['electric', 'water'])
            $('btn-meter-' + type).className =
                'btn btn-sm ' + (type === this.currentMeterType ? 'btn-primary' : 'btn-outline');
    };
    App.changedInitialReadings = function (id) {
        const room = this.rooms.find((r) => Number(r.room_id) === Number(id));
        const out = {};
        for (const t of ['water', 'electric']) {
            const v = Number($('edit-initial-' + t).value);
            if (v !== Number(room?.['initial_' + t + '_value'] || 0)) out['initial_' + t + '_meter'] = v;
        }
        return out;
    };
    App.inviteStaff = async function () {
        const box = dialog('เชิญเจ้าหน้าที่');
        const form = node('form', undefined, box);
        const label = node('label', 'อีเมลเจ้าหน้าที่', form);
        const email = node('input', undefined, label);
        email.type = 'email';
        email.required = true;
        email.className = 'form-control';
        const choices = node('div', undefined, form);
        choices.className = 'permission-grid';
        const fields = {};
        for (const [key, text] of Object.entries(permissionNames)) {
            const label = node('label', undefined, choices);
            const cb = node('input', undefined, label);
            cb.type = 'checkbox';
            label.append(document.createTextNode(' ' + text));
            fields[key] = cb;
        }
        const result = node('div', undefined, box);
        const submit = button('สร้างลิงก์เชิญ', () => form.requestSubmit(), form);
        form.onsubmit = async (e) => {
            e.preventDefault();
            submit.disabled = true;
            try {
                const permissions = Object.fromEntries(
                    Object.entries(fields).map(([k, v]) => [k, v.checked]),
                );
                if (!Object.values(permissions).some(Boolean)) throw Error('เลือกสิทธิ์อย่างน้อยหนึ่งรายการ');
                const data = await this.api(
                    '/api/dormitories/' + this.currentDorm.dorm_id + '/staff/invitations',
                    { method: 'POST', body: JSON.stringify({ email: email.value, permissions }) },
                );
                form.hidden = true;
                node('p', 'สร้างคำเชิญแล้ว', result);
                const link = node('input', undefined, result);
                link.className = 'form-control';
                link.readOnly = true;
                link.value = data.invitation_url;
                button(
                    'คัดลอกลิงก์',
                    async () => {
                        await navigator.clipboard.writeText(link.value);
                        this.showToast('คัดลอกแล้ว', 'success');
                    },
                    result,
                );
            } catch (error) {
                this.showToast(error.message, 'error');
                submit.disabled = false;
            }
        };
    };
    App.categoryLabel = (value) =>
        ({
            electrical: 'ไฟฟ้า',
            electric: 'ไฟฟ้า',
            plumbing: 'ประปา',
            water: 'ประปา',
            furniture: 'เฟอร์นิเจอร์',
            equipment: 'อุปกรณ์ภายในห้อง',
            air_conditioner: 'เครื่องปรับอากาศ',
            aircon: 'เครื่องปรับอากาศ',
            structure: 'โครงสร้าง',
            other: 'อื่น ๆ',
            internet: 'อินเทอร์เน็ต',
        })[value] || value;
    // In-place slip preview, including the thumbnail in the payments table.
    document.addEventListener('click', (event) => {
        const link = event.target.closest('a[href]');
        if (
            !link ||
            !link.closest('#view-payments, #modal-verify-slip, #view-repairs, #modal-repair-details') ||
            !link.querySelector('img')
        )
            return;
        event.preventDefault();
        const repair = !!link.closest('#view-repairs, #modal-repair-details');
        const box = dialog(repair ? 'ภาพประกอบการแจ้งซ่อม' : 'หลักฐานการชำระเงิน');
        const img = node('img', undefined, box);
        img.src = link.href;
        img.alt = repair ? 'ภาพประกอบการแจ้งซ่อม' : 'สลิปชำระเงิน';
        img.className = 'evidence-image';
    });
    const paymentFilter = node('label', 'รอบเดือนที่เรียกเก็บ');
    paymentFilter.className = 'payment-month-filter';
    const paymentMonth = node('input', undefined, paymentFilter);
    paymentMonth.id = 'payment-cycle-input';
    paymentMonth.type = 'month';
    paymentMonth.className = 'form-control';
    paymentMonth.required = true;
    $('view-payments').prepend(paymentFilter);
    paymentMonth.addEventListener('change', () => {
        if (paymentMonth.value) App.loadPayments();
    });
    // Meter photo selection resets with each month, floor and utility load.
    const photoBox = $('meter-photo-dropzone');
    const tag = node('p', 'เลือกห้องเพื่อดูรูปมิเตอร์');
    tag.id = 'meter-photo-context';
    photoBox.before(tag);
    const scope = node('select');
    scope.className = 'form-control';
    scope.id = 'meter-photo-scope';
    for (const [value, text] of [
        ['floor', 'ภาพรวมตามชั้น'],
        ['room', 'ภาพแยกรายห้อง'],
    ]) {
        const option = node('option', text, scope);
        option.value = value;
    }
    photoBox.before(scope);
    scope.value = 'room';
    const roomLabel = node('label', 'เลือกห้องถ่ายมิเตอร์');
    roomLabel.className = 'form-label';
    const photoRoom = node('select', undefined, roomLabel);
    photoRoom.id = 'meter-photo-room';
    photoRoom.className = 'form-control';
    photoRoom.onchange = () =>
        App.showMeterRoom(App.meters.find((room) => String(room.room_id) === photoRoom.value));
    photoBox.before(roomLabel);
    scope.onchange = () => {
        App.currentMeterPhotoBase64 = null;
        App.bindMeterSelection();
    };
    App.canSaveCurrentMeter = function () {
        return (
            this.currentDorm?.access_role === 'owner' ||
            ['record', 'review'].some(
                (action) => this.currentDorm?.permissions?.['can_' + action + '_' + this.currentMeterType],
            )
        );
    };
    App.updateMeterControls = function () {
        const tenant = this.meterPermissions.find(
            (p) => p.utility_type === this.currentMeterType,
        )?.tenant_can_record;
        this.tenantMeterMode = !!tenant;
        const upload = photoBox.nextElementSibling;
        if (upload) upload.hidden = false;
        $('meter-photo-file-input').disabled = false;
        scope.hidden = false;
        for (const save of document.querySelectorAll('#view-meters button[onclick*="saveAllMeters"]'))
            save.disabled = !this.canSaveCurrentMeter();
    };
    App.showMeterRoom = function (room) {
        this.meterPhotoVersion = (this.meterPhotoVersion || 0) + 1;
        this.selectedMeterRoom = room || null;
        photoRoom.value = room ? String(room.room_id) : '';
        const img = $('meter-photo-preview-img');
        const empty = $('meter-photo-preview-wrap');
        img.removeAttribute('src');
        img.style.display = 'none';
        empty.style.display = 'block';
        tag.textContent = room
            ? 'กำลังดูห้อง ' +
              room.room_number +
              ' · ชั้น ' +
              room.floor +
              (room.photo_batch_id && !room.reading_id ? ' · มีรูปแล้ว รอกรอกเลข' : '')
            : 'ไม่มีภาพในชั้นที่เลือก';
        if (room?.photo_url) {
            img.src = room.photo_url;
            img.style.display = 'block';
            empty.style.display = 'none';
        }
        if (this.currentMeterPhotoBase64) {
            this.currentMeterPhotoBase64 = null;
        }
        document
            .querySelectorAll('#meters-tbody tr')
            .forEach((row) =>
                row.classList.toggle('selected-meter', Number(row.dataset.roomId) === Number(room?.room_id)),
            );
    };
    App.bindMeterSelection = function () {
        photoRoom.replaceChildren();
        for (const room of this.meters)
            node('option', 'ห้อง ' + room.room_number + ' · ชั้น ' + room.floor, photoRoom).value =
                room.room_id;
        photoRoom.disabled = !this.meters.length;
        document.querySelectorAll('#meters-tbody tr').forEach((row, index) => {
            const room = this.meters[index];
            if (!room) return;
            row.dataset.roomId = room.room_id;
            const selectRoom = () => {
                if (this.selectedMeterRoom?.room_id !== room.room_id) this.showMeterRoom(room);
            };
            row.onclick = selectRoom;
            const input = row.querySelector('.meter-input');
            if (input) input.onfocus = selectRoom;
        });
        this.showMeterRoom(this.meters[0]);
    };
    App.meterPhotoContext = function () {
        return JSON.stringify([
            this.currentDorm?.dorm_id,
            $('meter-cycle-input').value,
            this.currentMeterType,
            $('meter-floor-select').value,
            scope.value,
            this.selectedMeterRoom?.room_id,
        ]);
    };
    App.refreshMeterPhotos = async function () {
        const context = this.meterPhotoContext();
        const result = await this.api(
            '/api/dormitories/' +
                this.currentDorm.dorm_id +
                '/meters?billing_month=' +
                $('meter-cycle-input').value +
                '-01&utility_type=' +
                this.currentMeterType +
                '&floor=' +
                $('meter-floor-select').value,
        );
        if (context !== this.meterPhotoContext()) return;
        for (const room of this.meters) {
            const remote = (result.meters || []).find((m) => m.room_id === room.room_id);
            if (remote) {
                room.photo_url = remote.photo_url;
                room.photo_batch_id = remote.photo_batch_id;
            }
        }
        if (!this.currentMeterPhotoBase64)
            this.showMeterRoom(
                this.meters.find((m) => m.room_id === this.selectedMeterRoom?.room_id) || this.meters[0],
            );
    };
    const photoActions = node('div', undefined, photoBox.parentElement);
    photoActions.className = 'workflow-actions';
    const savePhoto = button(
        'บันทึกรูปไว้ก่อน',
        async () => {
            const canCapture =
                App.currentDorm?.access_role === 'owner' ||
                App.currentDorm?.permissions?.['can_capture_' + App.currentMeterType];
            if (!canCapture) throw Error('ไม่มีสิทธิ์ถ่ายรูปมิเตอร์ประเภทนี้');
            if (!App.currentMeterPhotoBase64) throw Error('ถ่ายหรือเลือกรูปก่อน แล้วกดบันทึกรูปไว้ก่อน');
            const room = App.selectedMeterRoom;
            if (scope.value === 'room' && !room) throw Error('เลือกห้องก่อนถ่ายรูป');
            const floor = scope.value === 'room' ? room.floor : $('meter-floor-select').value;
            if (floor === 'all' || floor === '' || !Number.isInteger(Number(floor)))
                throw Error('เลือกชั้นที่ถ่ายรูป');
            const context = App.meterPhotoContext();
            const result = await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/meter-photos', {
                method: 'POST',
                body: JSON.stringify({
                    billing_month: $('meter-cycle-input').value + '-01',
                    utility_type: App.currentMeterType,
                    floor: Number(floor),
                    ...(scope.value === 'room' ? { room_id: room.room_id } : {}),
                    photo_base64: App.currentMeterPhotoBase64,
                }),
            });
            if (context === App.meterPhotoContext()) {
                App.currentMeterPhotoBase64 = null;
                $('meter-photo-file-input').value = '';
                await App.refreshMeterPhotos();
            }
            App.showToast(result.message, 'success');
        },
        photoActions,
    );
    savePhoto.id = 'save-meter-photo-only';
    savePhoto.className = 'btn btn-primary';
    const reloadPhotos = button('โหลดรูปจากมือถือ', () => App.refreshMeterPhotos(), photoActions);
    reloadPhotos.id = 'refresh-meter-photos';
    node(
        'p',
        'เลือกห้อง → ถ่ายรูป → กดบันทึกรูปไว้ก่อน แล้วเปิดบนคอมพิวเตอร์หรือกดโหลดรูปจากมือถือ เพื่อกรอกเลขต่อได้ โดยยังไม่สร้างรายการเลขมิเตอร์',
        photoBox.parentElement,
    ).className = 'meter-photo-help';
    const oldSave = App.saveAllMeters;
    App.saveAllMeters = async function () {
        if (!this.canSaveCurrentMeter()) {
            this.showToast('ไม่มีสิทธิ์บันทึกหรือตรวจมิเตอร์ประเภทนี้', 'warning');
            return;
        }
        if (this.tenantMeterMode && !this.currentMeterPhotoBase64) {
            const unsubmitted = [...document.querySelectorAll('.meter-input')].some(
                (input) =>
                    input.value.trim() &&
                    !this.meters.find((m) => Number(m.room_id) === Number(input.dataset.roomId))
                        ?.submitted_by_tenant_id &&
                    !this.meters.find((m) => Number(m.room_id) === Number(input.dataset.roomId))
                        ?.photo_batch_id,
            );
            if (unsubmitted) {
                this.showToast('ให้ผู้เช่าส่งเลขและรูปมิเตอร์ก่อน เจ้าหน้าที่จึงตรวจยืนยันได้', 'warning');
                return;
            }
        }
        if (scope.value === 'room' && this.currentMeterPhotoBase64) {
            if (!this.selectedMeterRoom) {
                this.showToast('เลือกห้องก่อนบันทึก', 'warning');
                return;
            }
            const input = document.querySelector(
                '.meter-input[data-room-id="' + this.selectedMeterRoom.room_id + '"]',
            );
            if (!this.currentMeterPhotoBase64 || !input?.value.trim()) {
                this.showToast('แนบภาพและกรอกเลขของห้องที่เลือก', 'warning');
                return;
            }
            await this.api('/api/dormitories/' + this.currentDorm.dorm_id + '/meters', {
                method: 'POST',
                body: JSON.stringify({
                    billing_month: $('meter-cycle-input').value + '-01',
                    utility_type: this.currentMeterType,
                    floor: this.selectedMeterRoom.floor,
                    room_id: this.selectedMeterRoom.room_id,
                    photo_base64: this.currentMeterPhotoBase64,
                    readings: [
                        {
                            room_id: this.selectedMeterRoom.room_id,
                            previous_value: input.dataset.prev,
                            current_value: input.value,
                        },
                    ],
                }),
            });
            this.showToast('บันทึกภาพรายห้องแล้ว', 'success');
            await this.loadMeters();
            return;
        }
        return oldSave.call(this);
    };
    // Scheduling is available beside the invoice list and uses the same dorm policy.
    const schedule = node('section');
    schedule.className = 'panel-card invoice-schedule';
    $('view-invoices').prepend(schedule);
    node('h3', 'ส่งใบแจ้งหนี้อัตโนมัติ', schedule);
    const enabledLabel = node('label', undefined, schedule);
    const enabled = node('input', undefined, enabledLabel);
    enabled.type = 'checkbox';
    enabledLabel.append(document.createTextNode(' เปิดส่งตามกำหนด'));
    const dayLabel = node('label', 'ส่งบิลทุกวันที่', schedule);
    const day = node('input', undefined, dayLabel);
    day.type = 'number';
    day.min = 1;
    day.max = 28;
    day.className = 'form-control';
    const timeLabel = node('label', 'เวลา', schedule);
    const time = node('input', undefined, timeLabel);
    time.type = 'text';
    time.placeholder = '14:30';
    time.className = 'form-control';
    time.pattern = '([01][0-9]|2[0-3]):[0-5][0-9]';
    const dueLabel = node('label', 'กำหนดชำระวันที่ (เดือนถัดไป)', schedule);
    const due = node('input', undefined, dueLabel);
    due.type = 'number';
    due.min = 1;
    due.max = 31;
    due.className = 'form-control';
    due.required = true;
    const remarksLabel = node('label', 'หมายเหตุท้ายบิล — ข้อละหนึ่งบรรทัด', schedule);
    const oldRemarks = $('invoice-remarks-input');
    const oldWrap = oldRemarks.parentElement;
    const remarks = node('textarea', undefined, remarksLabel);
    remarks.id = 'invoice-remarks-input';
    remarks.rows = 3;
    remarks.maxLength = 5000;
    remarks.className = 'form-control';
    oldWrap.remove();
    const scheduleMessage = node('p', undefined, schedule);
    let policy = {};
    App.loadInvoiceSchedule = async function () {
        const owner = this.currentDorm?.access_role === 'owner';
        schedule.hidden = !owner;
        if (!owner) return;
        const data = await this.api('/api/dormitories/' + this.currentDorm.dorm_id);
        policy = data.dormitory.settings;
        remarks.value = policy.invoice_remarks || '';
        due.value = policy.invoice_due_day || 10;
        enabled.checked = policy.invoice_auto_send;
        day.value = policy.invoice_send_day;
        time.value = String(policy.invoice_send_time).slice(0, 5);
        scheduleMessage.textContent =
            'ส่งเฉพาะใบแจ้งหนี้ที่สร้างแล้วและยังไม่ชำระ · เปิดเซิร์ฟเวอร์ไว้ตามเวลาที่กำหนด';
    };
    button(
        'บันทึกเวลาส่ง',
        async () => {
            if (!due.checkValidity() || !day.checkValidity() || !time.checkValidity() || !time.value)
                throw Error('ระบุวันที่ 1–28 และเวลา HH:mm');
            await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/policies', {
                method: 'PUT',
                body: JSON.stringify({
                    ...policy,
                    invoice_remarks: remarks.value,
                    invoice_due_day: Number(due.value),
                    invoice_auto_send: enabled.checked,
                    invoice_send_day: Number(day.value),
                    invoice_send_time: time.value,
                }),
            });
            App.showToast('บันทึกเวลาส่งอัตโนมัติแล้ว', 'success');
        },
        schedule,
    );
    const result = node('div', undefined, $('view-invoices'));
    result.id = 'invoice-send-results';
    result.setAttribute('role', 'status');
    $('invoice-remarks-input').placeholder = 'ระบุเฉพาะข้อความที่ต้องการแสดงในบิล ข้อละหนึ่งบรรทัด';
    // Confirmed appointments use red day markers; cancelled jobs remain available in history.
    const repairs = $('view-repairs');
    const left = node('div');
    left.className = 'repair-main';
    const right = node('aside');
    right.className = 'repair-calendar panel-card';
    while (repairs.firstChild) left.append(repairs.firstChild);
    repairs.append(left, right);
    repairs.classList.add('repair-layout');
    const toggle = node('label', undefined, left);
    const closed = node('input', undefined, toggle);
    closed.id = 'repairs-include-closed';
    closed.type = 'checkbox';
    toggle.hidden = true;
    const filterLabel = node('label', 'สถานะงานซ่อม', left);
    const filter = node('select', undefined, filterLabel);
    filter.id = 'repair-state-filter';
    filter.className = 'form-control';
    for (const [value, label] of [
        ['active', 'งานปัจจุบันทั้งหมด'],
        ['pending', 'รอดำเนินการ (Pending)'],
        ['in_progress', 'กำลังดำเนินการซ่อม (In Progress)'],
        ['done', 'ซ่อมเสร็จสิ้น (Done)'],
        ['cancelled', 'ยกเลิก (Cancelled)'],
        ['all', 'ทุกสถานะ'],
    ]) {
        const option = node('option', label, filter);
        option.value = value;
    }
    left.prepend(filterLabel);
    filter.onchange = () => App.loadRepairs();
    closed.onchange = () => App.loadRepairs();
    const month = node('input', undefined, right);
    month.type = 'month';
    month.className = 'form-control';
    month.value = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: '2-digit' }).slice(0, 7);
    month.value = new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0');
    const calendar = node('div', undefined, right);
    calendar.className = 'appointment-calendar';
    const details = node('div', undefined, right);
    month.onchange = () => App.renderRepairCalendar();
    App.renderRepairCalendar = function () {
        calendar.replaceChildren();
        details.replaceChildren();
        const [year, m] = month.value.split('-').map(Number);
        if (!year || !m) return;
        for (const label of ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']) node('span', label, calendar);
        for (let n = 0; n < new Date(year, m - 1, 1).getDay(); n++) node('span', '', calendar);
        for (let d = 1; d <= new Date(year, m, 0).getDate(); d++) {
            const key = month.value + '-' + String(d).padStart(2, '0');
            const appointments = (this.activeRepairs || this.repairs).filter(
                (r) =>
                    r.appointment_status === 'confirmed' &&
                    r.status !== 'cancelled' &&
                    r.status !== 'done' &&
                    new Intl.DateTimeFormat('en-CA', {
                        timeZone: 'Asia/Bangkok',
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                    }).format(new Date(r.scheduled_at)) === key,
            );
            const dayButton = button(
                String(d),
                () => {
                    details.replaceChildren();
                    node('h4', 'นัดหมาย ' + d + '/' + m, details);
                    if (!appointments.length) node('p', 'ไม่มีนัดยืนยัน', details);
                    for (const r of appointments)
                        button(
                            'ห้อง ' +
                                r.room_number +
                                ' · ' +
                                new Date(r.scheduled_at).toLocaleTimeString('th-TH', {
                                    timeZone: 'Asia/Bangkok',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    hour12: false,
                                }) +
                                ' · ' +
                                this.categoryLabel(r.category),
                            () => this.openRepairModal(r.issue_id),
                            details,
                        );
                },
                calendar,
            );
            if (appointments.length) {
                dayButton.classList.add('has-appointment');
                dayButton.setAttribute('aria-label', d + ' มีนัดยืนยัน ' + appointments.length + ' รายการ');
            }
        }
        this.refreshRepairRequests?.();
    };
    // Native datetime inputs may use AM/PM depending on device locale; use explicit 24-hour fields.
    const appointmentFields = [];
    document.querySelectorAll('input[type="datetime-local"]').forEach((input) => {
        input.type = 'hidden';
        const wrap = node('div');
        wrap.className = 'appointment-fields';
        input.after(wrap);
        const dateLabel = node('label', 'วันนัดหมาย', wrap);
        const date = node('input', undefined, dateLabel);
        date.type = 'date';
        date.className = 'form-control';
        const timeLabel = node('label', 'เวลา', wrap);
        const time = node('input', undefined, timeLabel);
        time.type = 'text';
        time.placeholder = '14:30';
        time.className = 'form-control';
        time.pattern = '([01][0-9]|2[0-3]):[0-5][0-9]';
        const sync = () => {
            input.value =
                date.value && time.value && time.checkValidity() ? date.value + 'T' + time.value : '';
        };
        date.oninput = sync;
        time.oninput = sync;
        appointmentFields.push({ input, date, time });
    });
    const existingOpenRepair = App.openRepairModal;
    App.openRepairModal = function (id) {
        existingOpenRepair.call(this, id);
        for (const fields of appointmentFields) {
            fields.date.value = fields.input.value.slice(0, 10);
            fields.time.value = fields.input.value.slice(11, 16);
        }
    };
    const existingSubmitRepair = App.submitUpdateRepair;
    App.submitUpdateRepair = async function () {
        if ($('repair-status-select').value !== 'cancelled')
            for (const fields of appointmentFields) {
                if (
                    (fields.date.value || fields.time.value) &&
                    (!fields.date.value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time.value))
                ) {
                    this.showToast('กรุณาเลือกวันและเวลาให้ครบ เช่น 14:30', 'warning');
                    return;
                }
            }
        return existingSubmitRepair.call(this);
    };
    const existingOpenInvoice = App.viewInvoiceModal;
    const editRemarks = button(
        'แก้ไขหมายเหตุใบแจ้งหนี้',
        () => {
            const bill = App.currentInvoiceData;
            if (!bill) return;
            const box = dialog('หมายเหตุใบแจ้งหนี้ ห้อง ' + bill.room_number);
            node('p', 'ระบุข้อความหมายเหตุข้อละหนึ่งบรรทัด ระบบแสดงเฉพาะข้อความที่คุณกำหนด', box);
            const input = node('textarea', undefined, box);
            input.className = 'form-control';
            input.rows = 5;
            input.maxLength = 5000;
            input.value = bill.remarks || '';
            const save = button(
                'บันทึกหมายเหตุ',
                async () => {
                    save.disabled = true;
                    try {
                        await App.api('/api/invoices/' + bill.bill_id + '/remarks', {
                            method: 'PUT',
                            body: JSON.stringify({ remarks: input.value }),
                        });
                        box.close();
                        await App.viewInvoiceModal(bill.bill_id);
                    } finally {
                        save.disabled = false;
                    }
                },
                box,
            );
        },
        $('invoice-render-box').parentElement,
    );
    App.viewInvoiceModal = async function (id) {
        await existingOpenInvoice.call(this, id);
        editRemarks.hidden =
            this.currentInvoiceData?.payment_status === 'paid' ||
            (this.currentDorm.access_role !== 'owner' && !this.currentDorm.permissions?.can_manage_bills);
        if (this.currentDorm.access_role !== 'owner')
            document.querySelectorAll('#modal-invoice-view button').forEach((el) => {
                if (/sendCurrentInvoiceLine/.test(el.getAttribute('onclick') || ''))
                    el.hidden = !this.currentDorm.permissions?.can_send_notifications;
            });
    };
    const existingInit = App.init;
    App.init = async function () {
        await existingInit.call(this);
        if (new URLSearchParams(location.search).has('login') && !this.token) this.showAuthModal('login');
    };
})();
