/* Room equipment editors and repair evidence; no fixed equipment catalog. */
(() => {
    const $ = (id) => document.getElementById(id),
        node = (tag, text, parent) => {
            const n = document.createElement(tag);
            if (text !== undefined) n.textContent = text;
            parent?.append(n);
            return n;
        };
    const button = (text, action, parent) => {
        const b = node('button', text, parent);
        b.type = 'button';
        b.className = 'btn btn-outline';
        b.onclick = action;
        return b;
    };
    const escape = (value) => {
        const s = document.createElement('span');
        s.textContent = value || '';
        return s.innerHTML;
    };
    App.equipmentLabel = (i) =>
        escape(
            i.equipment_name_snapshot
                ? i.equipment_category_snapshot + ' / ' + i.equipment_name_snapshot
                : App.categoryLabel(i.category),
        );
    App.populateAmenitiesCheckboxes = function (id, selected = []) {
        const box = $(id);
        box.replaceChildren();
        box.style.display = 'block';
        const rows = node('div', undefined, box);
        rows.className = 'equipment-rows';
        const existing = id.startsWith('edit')
            ? this.rooms.find((r) => r.room_id === Number($('edit-room-id').value))?.equipment || []
            : selected.map((name) => (typeof name === 'string' ? { name } : name));
        const all = [
                ...(this.equipmentOptions || []),
                ...(this.rooms || []).flatMap((r) => r.equipment || []),
            ],
            categories = [...new Set(all.map((e) => e.category_name).filter(Boolean))];
        const list = (suffix, values) => {
            const dl = node('datalist', undefined, box);
            dl.id = id + '-' + suffix;
            values.forEach((v) => (node('option', v, dl).value = v));
            return dl.id;
        };
        const catList = list('categories', categories);
        const add = (e = {}) => {
            const row = node('fieldset', undefined, rows);
            row.className = 'equipment-editor';
            row.dataset.equipmentId = e.equipment_id || '';
            const input = (key, title, value, type = 'text') => {
                const label = node('label', title, row);
                const f = node('input', undefined, label);
                f.type = type;
                f.className = 'form-control';
                f.dataset.key = key;
                f.value = value ?? '';
                return f;
            };
            const category = input('category_name', 'หมวด', e.category_name);
            category.setAttribute('list', catList);
            const name = input('name', 'ชื่ออุปกรณ์', e.name || e.equipment_name);
            const suggestions = node('datalist', undefined, row);
            App.equipmentSuggestionId = (App.equipmentSuggestionId || 0) + 1;
            suggestions.id = id + '-names-' + App.equipmentSuggestionId;
            name.setAttribute('list', suggestions.id);
            const refreshNames = () => {
                const categoryName = category.value.trim();
                const entries = [
                    ...all,
                    ...[...rows.children].map((r) => ({
                        category_name: r.querySelector('[data-key=category_name]')?.value.trim(),
                        name: r.querySelector('[data-key=name]')?.value.trim(),
                    })),
                ];
                suggestions.replaceChildren();
                for (const value of new Set(
                    entries
                        .filter((x) => x.category_name === categoryName)
                        .map((x) => x.name)
                        .filter(Boolean),
                )) {
                    node('option', value, suggestions).value = value;
                }
            };
            category.addEventListener('input', () => {
                name.value = '';
                refreshNames();
            });
            name.addEventListener('focus', refreshNames);
            category.addEventListener('focus', () => {
                const values = new Set([
                    ...categories,
                    ...[...rows.querySelectorAll('[data-key=category_name]')]
                        .map((f) => f.value.trim())
                        .filter(Boolean),
                ]);
                const choices = document.getElementById(catList);
                choices.replaceChildren();
                values.forEach((value) => (node('option', value, choices).value = value));
            });
            refreshNames();
            const qty = input('quantity', 'จำนวน', e.quantity || 1, 'number');
            qty.min = '1';
            qty.step = '1';
            input('brand', 'ยี่ห้อ', e.brand);
            input('model', 'รุ่น', e.model);
            input('details', 'รายละเอียด/ตำแหน่ง', e.details);
            const lab = node('label', 'อนุญาตให้แจ้งซ่อม', row),
                check = node('input', undefined, lab);
            check.type = 'checkbox';
            check.dataset.key = 'is_repairable';
            check.checked = e.is_repairable !== false;
            button('นำรายการออก', () => row.remove(), row);
        };
        existing.forEach(add);
        const copyLabel = node('label', 'คัดลอกชุดอุปกรณ์จากห้อง', box),
            copy = node('select', undefined, copyLabel);
        copy.className = 'form-control';
        node('option', 'เลือกห้องต้นแบบ', copy).value = '';
        for (const r of this.rooms || []) {
            if (r.equipment?.length) node('option', 'ห้อง ' + r.room_number, copy).value = r.room_id;
        }
        button(
            'คัดลอก',
            () => {
                const r = this.rooms.find((r) => r.room_id === Number(copy.value));
                if (r) {
                    rows.replaceChildren();
                    r.equipment.forEach((e) => add({ ...e, equipment_id: undefined }));
                }
            },
            box,
        );
        button('เพิ่มอุปกรณ์', () => add(), box);
        node('p', 'กำหนดหมวดและชื่อเอง ผู้เช่าจะเห็นเฉพาะรายการที่เปิดให้แจ้งซ่อมและมีหมวดแล้ว', box);
    };
    App.collectEquipment = function (id) {
        return [...$(id).querySelectorAll('.equipment-editor')].map((row) => {
            const e = {};
            if (row.dataset.equipmentId) e.equipment_id = Number(row.dataset.equipmentId);
            row.querySelectorAll('[data-key]').forEach(
                (f) => (e[f.dataset.key] = f.type === 'checkbox' ? f.checked : f.value.trim()),
            );
            if (!e.name || !e.category_name) throw Error('กรอกหมวดและชื่ออุปกรณ์ให้ครบ หรือนำแถวว่างออก');
            e.quantity = Number(e.quantity);
            if (!Number.isInteger(e.quantity) || e.quantity < 1) throw Error('จำนวนอุปกรณ์ต้องมากกว่าศูนย์');
            return e;
        });
    };
    for (const name of ['submitSingleRoom', 'submitBatchRooms', 'submitEditRoom']) {
        const old = App[name];
        App[name] = async function (...args) {
            try {
                return await old.apply(this, args);
            } catch (e) {
                this.showToast(e.message, 'warning');
            }
        };
    }
    const photoBox = $('repair-photo-box');
    const equipmentContext = node('p', '', photoBox.parentElement);
    const open = App.openRepairModal;
    App.openRepairModal = function (id) {
        open.call(this, id);
        const issue = this.repairs.find((i) => i.issue_id === id);
        equipmentContext.textContent =
            (issue?.equipment_name_snapshot
                ? issue.equipment_category_snapshot + ' / ' + issue.equipment_name_snapshot
                : 'รายการเดิมที่ยังไม่ได้ผูกอุปกรณ์') +
            (issue?.completion_requested && issue.status === 'in_progress'
                ? ' · รอผู้เช่าถ่ายรูปหลังซ่อมและยืนยัน'
                : '');
        if (issue?.after_image_url) {
            const image = node('img', undefined, equipmentContext);
            image.src = issue.after_image_url;
            image.alt = 'รูปหลังซ่อมจากผู้เช่า';
            image.style.cssText = 'display:block;max-height:220px;max-width:100%';
        }
    };
    const panel = node('section', undefined, $('view-dashboard'));
    panel.className = 'panel-card';
    node('h3', 'สถิติแจ้งซ่อมตามหมวดและอุปกรณ์', panel);
    const stats = node('div', undefined, panel);
    App.renderEquipmentStats = function (items) {
        stats.replaceChildren();
        if (!items.length) {
            node('p', 'ยังไม่มีข้อมูลการแจ้งซ่อม', stats);
            return;
        }
        const table = node('table', undefined, stats);
        table.className = 'data-table';
        const head = node('tr', undefined, node('thead', undefined, table));
        ['หมวด', 'อุปกรณ์', 'จำนวนคำขอ'].forEach((t) => node('th', t, head));
        const body = node('tbody', undefined, table);
        items.forEach((x) => {
            const row = node('tr', undefined, body);
            [x.category, x.equipment, x.count].forEach((v) => node('td', v, row));
        });
    };

    const bankPanel = node('section', undefined, $('view-settings'));
    bankPanel.className = 'panel-card';
    node('h3', 'บัญชีธนาคารรับชำระเงิน', bankPanel);
    const bankRows = node('div', undefined, bankPanel);
    function addBank(x = {}) {
        const row = node('div', undefined, bankRows);
        row.className = 'equipment-editor';
        for (const [key, title] of [
            ['bank_name', 'ธนาคาร'],
            ['bank_account_number', 'เลขบัญชี'],
            ['bank_account_name', 'ชื่อบัญชี'],
        ]) {
            const label = node('label', title, row),
                input = node('input', undefined, label);
            input.className = 'form-control';
            input.dataset.key = key;
            input.value = x[key] || '';
        }
        button('นำออก', () => row.remove(), row);
    }
    button('เพิ่มบัญชีธนาคาร', () => addBank(), bankPanel);
    node('p', 'กดบันทึกบัญชีธนาคารหลังเพิ่มหรือแก้ไขรายการ', bankPanel);
    button(
        'บันทึกบัญชีธนาคาร',
        async () => {
            try {
                const bank_accounts = [...bankRows.children].map((row) =>
                    Object.fromEntries(
                        [...row.querySelectorAll('[data-key]')].map((f) => [f.dataset.key, f.value.trim()]),
                    ),
                );
                await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/settings', {
                    method: 'PUT',
                    body: JSON.stringify({
                        bank_accounts,
                        promptpay_id: $('set-dorm-promptpay').value.trim(),
                    }),
                });
                App.showToast('บันทึกบัญชีธนาคารแล้ว', 'success');
            } catch (e) {
                App.showToast(e.message, 'error');
            }
        },
        bankPanel,
    );
    const loadSettings = App.loadSettings;
    App.loadSettings = async function (...args) {
        const result = await loadSettings.apply(this, args);
        const data = await this.api('/api/dormitories/' + this.currentDorm.dorm_id);
        bankRows.replaceChildren();
        (data.dormitory?.bank_accounts || []).forEach(addBank);
        return result;
    };
})();
