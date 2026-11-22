/* Staff sign-up, waiting state and owner approval. No dorm choice is accepted at sign-up. */
(() => {
    const $ = (id) => document.getElementById(id);
    const node = (tag, text, parent) => {
        const e = document.createElement(tag);
        if (text !== undefined) e.textContent = text;
        parent?.append(e);
        return e;
    };
    const button = (text, parent, run) => {
        const e = node('button', text, parent);
        e.type = 'button';
        e.className = 'btn btn-outline';
        e.onclick = async () => {
            if (e.disabled) return;
            e.disabled = true;
            try {
                await run();
            } catch (error) {
                App.showToast(error.message, 'error');
            } finally {
                e.disabled = false;
            }
        };
        return e;
    };
    const dialog = (title) => {
        const box = node('dialog');
        box.className = 'workflow-dialog staff-registration-dialog';
        const head = node('div', undefined, box);
        head.className = 'dialog-heading';
        node('h3', title, head);
        const close = button('×', head, () => box.close());
        close.setAttribute('aria-label', 'ปิดหน้าต่าง');
        box.addEventListener('close', () => box.remove());
        document.body.append(box);
        box.showModal();
        return box;
    };
    const labels = {
        can_manage_rooms: 'จัดการห้องพัก',
        can_review_registrations: 'ตรวจการลงทะเบียนและเอกสาร',
        can_manage_tenancies: 'จัดการผู้เช่า',
        can_capture_water: 'ถ่ายภาพมิเตอร์น้ำ',
        can_capture_electric: 'ถ่ายภาพมิเตอร์ไฟ',
        can_record_water: 'กรอกเลขมิเตอร์น้ำ',
        can_record_electric: 'กรอกเลขมิเตอร์ไฟ',
        can_review_water: 'ตรวจมิเตอร์น้ำ',
        can_review_electric: 'ตรวจมิเตอร์ไฟ',
        can_manage_bills: 'จัดการใบแจ้งหนี้',
        can_verify_payments: 'ตรวจหลักฐานชำระเงิน',
        can_manage_repairs: 'จัดการแจ้งซ่อม',
        can_send_notifications: 'ส่งข้อความ LINE',
    };
    const waiting = node('section');
    waiting.id = 'staff-waiting-screen';
    waiting.className = 'staff-waiting-screen';
    waiting.hidden = true;
    node('h2', 'บัญชีเจ้าหน้าที่', waiting);
    const state = node('p', 'กำลังตรวจสถานะ', waiting);
    state.setAttribute('role', 'status');
    node(
        'p',
        'แจ้งชื่อ-นามสกุลและเบอร์โทรที่สมัครให้เจ้าของหอพักค้นหาและอนุมัติ คุณยังไม่สามารถเข้าถึงข้อมูลหอพักก่อนอนุมัติ',
        waiting,
    );
    const retry = button('ส่งคำขอใหม่', waiting, async () => {
        await App.api('/api/auth/staff/resubmit', { method: 'POST', body: '{}' });
        await App.showStaffWaiting();
    });
    retry.hidden = true;
    button('ตรวจสอบสถานะอีกครั้ง', waiting, () => App.loadDormitories());
    button('ออกจากระบบ', waiting, () => App.logout());
    document.body.append(waiting);
    for (const key of ['showLandingPage', 'showAppLayout', 'showDormSelectScreen']) {
        const old = App[key];
        App[key] = function (...args) {
            waiting.hidden = true;
            return old.apply(this, args);
        };
    }
    App.showStaffWaiting = async function () {
        this.showLandingPage();
        $('landing-page').style.display = 'none';
        waiting.hidden = false;
        const result = await this.api('/api/auth/staff/status');
        const registration = result.registration;
        retry.hidden = !['rejected', 'cancelled'].includes(registration?.status);
        state.textContent =
            registration?.status === 'pending'
                ? 'สมัครเรียบร้อยแล้ว · รอเจ้าของอนุมัติ'
                : registration?.status === 'rejected'
                  ? 'ยังไม่ได้รับอนุมัติ · ' + (registration.review_note || 'ติดต่อเจ้าของหอพัก')
                  : 'ยังไม่มีสิทธิ์เข้าถึงหอพัก กรุณาติดต่อเจ้าของ';
    };
    App.openStaffRegister = function () {
        const box = dialog('สมัครบัญชีเจ้าหน้าที่');
        node('p', 'สมัครด้วยข้อมูลส่วนตัว ไม่ต้องเลือกหอพัก เจ้าของจะค้นหาและอนุมัติภายหลัง', box);
        const form = node('form', undefined, box);
        const fields = {};
        for (const [key, title, type] of [
            ['full_name', 'ชื่อ-นามสกุล', 'text'],
            ['email', 'อีเมล', 'email'],
            ['phone', 'เบอร์โทร', 'tel'],
            ['password', 'ตั้งรหัสผ่าน', 'password'],
        ]) {
            const label = node('label', title, form);
            label.className = 'form-label';
            const input = node('input', undefined, label);
            input.className = 'form-control';
            input.name = key;
            input.type = type;
            input.required = true;
            input.maxLength = key === 'password' ? 72 : key === 'full_name' ? 150 : 255;
            if (key === 'password') input.minLength = 8;
            input.autocomplete =
                key === 'password'
                    ? 'new-password'
                    : key === 'full_name'
                      ? 'name'
                      : key === 'phone'
                        ? 'tel'
                        : 'email';
            fields[key] = input;
        }
        const send = node('button', 'สมัครเจ้าหน้าที่', form);
        send.className = 'btn btn-primary';
        send.type = 'submit';
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (send.disabled || !form.reportValidity()) return;
            send.disabled = true;
            try {
                const data = await App.api('/api/auth/staff/register', {
                    method: 'POST',
                    body: JSON.stringify(
                        Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.value])),
                    ),
                });
                App.token = data.token;
                localStorage.setItem('dorm_token', App.token);
                App.currentUser = data.admin;
                box.close();
                App.showToast(data.message, 'success');
                await App.loadDormitories();
            } catch (error) {
            } finally {
                send.disabled = false;
            }
        };
    };
    const signup = button('สมัครเจ้าหน้าที่', $('navLinks'), () => App.openStaffRegister());
    signup.id = 'staff-signup-button';
    signup.classList.add('staff-signup-button');
    const permissionsDialog = (person, approve) => {
        const box = dialog(approve ? 'อนุมัติเจ้าหน้าที่เข้าหอพัก' : 'แก้ไขสิทธิ์เจ้าหน้าที่');
        node('p', person.full_name + ' · ' + person.phone, box);
        node('p', 'หอพัก · ' + App.currentDorm.name, box);
        const form = node('form', undefined, box);
        const grid = node('div', undefined, form);
        grid.className = 'permission-grid';
        const fields = {};
        for (const [key, title] of Object.entries(labels)) {
            const label = node('label', undefined, grid);
            const field = node('input', undefined, label);
            field.type = 'checkbox';
            field.checked = !!person[key];
            field.name = key;
            label.append(document.createTextNode(' ' + title));
            fields[key] = field;
        }
        let active;
        if (!approve) {
            const label = node('label', 'สถานะการใช้งาน', form);
            active = node('select', undefined, label);
            active.className = 'form-control';
            for (const [value, text] of [
                ['true', 'เปิดใช้งาน'],
                ['false', 'ระงับ'],
            ])
                node('option', text, active).value = value;
            active.value = String(!!person.is_active);
        }
        const send = node('button', approve ? 'อนุมัติและกำหนดสิทธิ์' : 'บันทึกสิทธิ์', form);
        send.className = 'btn btn-primary';
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (send.disabled) return;
            send.disabled = true;
            try {
                const permissions = Object.fromEntries(
                    Object.entries(fields).map(([k, v]) => [k, v.checked]),
                );
                if (approve && !Object.values(permissions).some(Boolean))
                    throw Error('เลือกสิทธิ์อย่างน้อยหนึ่งรายการ');
                const url =
                    '/api/dormitories/' +
                    App.currentDorm.dorm_id +
                    '/staff' +
                    (approve ? '/registrations/' + person.registration_id + '/review' : '');
                const result = await App.api(url, {
                    method: 'POST',
                    body: JSON.stringify(
                        approve
                            ? { decision: 'approve', permissions }
                            : {
                                  membership_id: person.membership_id,
                                  permissions,
                                  is_active: active.value === 'true',
                              },
                    ),
                });
                App.showToast(result.message, 'success');
                box.close();
                await App.loadStaff();
                if (approve)
                    document.querySelectorAll('.staff-search-result').forEach((e) => {
                        if (e.dataset.registrationId === String(person.registration_id)) e.remove();
                    });
            } catch (error) {
                App.showToast(error.message, 'error');
            } finally {
                send.disabled = false;
            }
        };
    };
    App.openStaffApproval = function () {
        const box = dialog('ค้นหาเจ้าหน้าที่ที่สมัครแล้ว');
        const form = node('form', undefined, box);
        const fields = {};
        for (const [key, title, type] of [
            ['full_name', 'ชื่อ-นามสกุลตามที่สมัคร', 'text'],
            ['phone', 'เบอร์โทรตามที่สมัคร', 'tel'],
        ]) {
            const label = node('label', title, form);
            label.className = 'form-label';
            const input = node('input', undefined, label);
            input.name = key;
            input.type = type;
            input.className = 'form-control';
            input.required = true;
            fields[key] = input;
        }
        const search = node('button', 'ค้นหาเจ้าหน้าที่', form);
        search.className = 'btn btn-primary';
        const results = node('div', undefined, box);
        results.setAttribute('aria-live', 'polite');
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (search.disabled || !form.reportValidity()) return;
            search.disabled = true;
            results.replaceChildren();
            try {
                const data = await App.api(
                    '/api/dormitories/' + App.currentDorm.dorm_id + '/staff/registrations/search',
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            full_name: fields.full_name.value,
                            phone: fields.phone.value,
                        }),
                    },
                );
                if (!data.registrations.length)
                    node(
                        'p',
                        'ไม่พบคำขอที่รออนุมัติ ตรวจสอบชื่อและเบอร์โทร หรือเจ้าหน้าที่อาจสังกัดหอพักแล้ว',
                        results,
                    );
                for (const person of data.registrations) {
                    const card = node('article', undefined, results);
                    card.className = 'staff-search-result';
                    card.dataset.registrationId = person.registration_id;
                    node('h4', person.full_name, card);
                    node('p', person.phone + ' · รออนุมัติ', card);
                    const actions = node('div', undefined, card);
                    actions.className = 'workflow-actions';
                    button('เลือกและกำหนดสิทธิ์', actions, () => permissionsDialog(person, true));
                    button('ไม่อนุมัติ', actions, async () => {
                        const reason = await DormUI.prompt('เหตุผลที่ไม่อนุมัติ');
                        if (!reason?.trim()) return;
                        const result = await App.api(
                            '/api/dormitories/' +
                                App.currentDorm.dorm_id +
                                '/staff/registrations/' +
                                person.registration_id +
                                '/review',
                            { method: 'POST', body: JSON.stringify({ decision: 'reject', reason }) },
                        );
                        App.showToast(result.message, 'success');
                        card.remove();
                    });
                }
            } catch (error) {
            } finally {
                search.disabled = false;
            }
        };
    };
    App.inviteStaff = App.openStaffApproval;
    App.openAddStaffModal = App.openStaffApproval;
    const load = App.loadStaff;
    App.loadStaff = async function () {
        await load.call(this);
        for (const [i, person] of this.staff.entries()) {
            const cell = $('staff-tbody').children[i]?.lastElementChild;
            if (cell) button('แก้ไขสิทธิ์', cell, () => permissionsDialog(person, false));
        }
    };
})();
