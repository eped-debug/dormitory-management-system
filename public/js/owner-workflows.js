/* Navigation, room cards and review workflows shared by owner and staff. */
(() => {
    const $ = (id) => document.getElementById(id);
    const node = (tag, text, parent) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        parent?.append(element);
        return element;
    };
    const button = (text, action, parent) => {
        const element = node('button', text, parent);
        element.type = 'button';
        element.className = 'btn btn-outline';
        element.onclick = async () => {
            if (element.disabled || element.getAttribute('aria-busy') === 'true') return;
            element.setAttribute('aria-busy', 'true');
            try {
                await action();
            } catch (error) {
                App.showToast(error.message, 'error');
            } finally {
                element.removeAttribute('aria-busy');
            }
        };
        return element;
    };
    const dialog = (title) => {
        const box = node('dialog');
        box.className = 'workflow-dialog';
        node('h3', title, box);
        button('ปิด', () => box.close(), box).classList.add('dialog-close');
        box.addEventListener('close', () => box.remove());
        document.body.append(box);
        box.showModal();
        return box;
    };

    App.readNavigation = function () {
        const params = new URLSearchParams(location.search);
        if (params.has('dorm_id'))
            return {
                dormId: Number(params.get('dorm_id')),
                view: params.get('view'),
                tenantTab: params.get('tenant_tab'),
            };
        try {
            return JSON.parse(localStorage.getItem('dorm_navigation_' + this.currentUser?.admin_id)) || {};
        } catch {
            return {};
        }
    };
    const switchView = App.switchView;
    App.switchView = function (view) {
        switchView.call(this, view);
        if (this.currentUser && this.currentDorm) {
            localStorage.setItem(
                'dorm_navigation_' + this.currentUser.admin_id,
                JSON.stringify({ dormId: this.currentDorm.dorm_id, view: this.currentView }),
            );
        }
        if (matchMedia('(max-width: 900px)').matches) setSidebar(true);
    };
    const selectScreen = App.showDormSelectScreen;
    App.showDormSelectScreen = function () {
        localStorage.removeItem('dorm_navigation_' + this.currentUser?.admin_id);
        // A deliberate return to the dorm picker supersedes a rich-menu deep link.
        if (location.search) history.replaceState(null, '', location.pathname);
        selectScreen.call(this);
    };
    const sidebar = document.querySelector('.sidebar');
    sidebar.id = 'owner-sidebar';
    const toggle = button('', () => {
        const collapsed = !$('app-layout').classList.contains('sidebar-collapsed');
        setSidebar(collapsed);
        localStorage.setItem('dorm_sidebar_collapsed', String(collapsed));
    });
    toggle.id = 'toggle-sidebar';
    toggle.setAttribute('aria-controls', sidebar.id);
    const toggleIcon = node('span', 'chevron_left', toggle);
    toggleIcon.className = 'material-symbols-outlined';
    toggleIcon.setAttribute('aria-hidden', 'true');
    sidebar.prepend(toggle);
    sidebar.querySelectorAll('.nav-item').forEach((item) => {
        const label = item
            .querySelector('span:not(.material-symbols-outlined):not(.badge)')
            ?.textContent.trim();
        if (label) {
            item.title = label;
            item.setAttribute('aria-label', label);
        }
    });
    function setSidebar(collapsed) {
        $('app-layout').classList.toggle('sidebar-collapsed', collapsed);
        toggleIcon.textContent = collapsed ? 'chevron_right' : 'chevron_left';
        toggle.title = collapsed ? 'ขยายเมนู' : 'ย่อเมนู';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-expanded', String(!collapsed));
    }
    setSidebar(
        localStorage.getItem('dorm_sidebar_collapsed') === 'true' || matchMedia('(max-width: 900px)').matches,
    );

    App.renderRoomCards = function (rooms) {
        const container = $('rooms-tbody');
        container.replaceChildren();
        if (!rooms.length) node('p', 'ไม่พบข้อมูลห้องพักตามเงื่อนไข', container);
        for (const room of rooms) {
            const card = node('article', undefined, container);
            card.className = 'room-summary-card';
            const top = node('div', undefined, card);
            top.className = 'room-card-heading';
            node('h3', 'ห้อง ' + room.room_number, top);
            const status = node(
                'strong',
                { vacant: 'ห้องว่าง', occupied: 'มีผู้เช่า', maintenance: 'ปิดปรับปรุง' }[room.status] ||
                    room.status,
                top,
            );
            status.className = 'room-status room-status-' + room.status;
            node('p', 'ชั้น ' + room.floor + ' · ' + (room.room_type_name || 'ห้องมาตรฐาน'), card);
            const rent =
                room.status === 'occupied' ? (room.tenant_rent_amount ?? room.room_rate) : room.room_rate;
            node('p', Number(rent || 0).toLocaleString('th-TH') + ' บาท/เดือน', card).className =
                'room-card-price';
            if (room.tenant_name) node('p', 'ผู้เช่า ' + room.tenant_name, card);
            const actions = node('div', undefined, card);
            actions.className = 'workflow-actions';
            button('ดูข้อมูลห้อง', () => this.openRoomDetails(room.room_id), actions);
            button('แก้ไข', () => this.openEditRoomModal(room.room_id), actions);
            if (room.status === 'vacant')
                button('ลบห้อง', () => this.deleteRoom(room.room_id, room.room_number), actions);
        }
    };
    App.openRoomDetails = function (id) {
        const room = this.rooms.find((item) => item.room_id === id);
        if (!room) return;
        const box = dialog('ข้อมูลห้อง ' + room.room_number);
        node('p', 'ชั้น ' + room.floor + ' · ' + (room.room_type_name || 'ห้องมาตรฐาน'), box);
        if (room.tenant_name) node('p', room.tenant_name + ' · ' + (room.tenant_phone || ''), box);
        node('h4', 'อุปกรณ์และสิ่งอำนวยความสะดวก', box);
        const groups = new Map();
        for (const equipment of room.equipment || []) {
            const category = equipment.category_name || 'ยังไม่กำหนดหมวด';
            if (!groups.has(category)) groups.set(category, []);
            groups.get(category).push(equipment);
        }
        if (!groups.size) node('p', 'ยังไม่มีรายการอุปกรณ์', box);
        for (const [category, equipment] of groups) {
            const section = node('details', undefined, box);
            section.className = 'equipment-category';
            section.open = true;
            node('summary', category + ' (' + equipment.length + ' รายการ)', section);
            const list = node('ul', undefined, section);
            for (const item of equipment)
                node(
                    'li',
                    (item.name || item.equipment_name) +
                        ' × ' +
                        item.quantity +
                        (item.details ? ' · ' + item.details : ''),
                    list,
                );
        }
        button(
            'แก้ไขข้อมูลห้อง',
            () => {
                box.close();
                this.openEditRoomModal(id);
            },
            box,
        );
    };

    // A shared selector applies the same filtering before slicing either dataset.
    for (const [type, target] of [
        ['tenant', 'content-active-tenants'],
        ['registration', 'content-pending-tenants'],
    ]) {
        const controls = node('div');
        controls.className = 'people-filters';
        controls.id = type + '-filters';
        controls.dataset.page = '1';
        for (const [suffix, title, options] of [
            ['floor', 'ชั้น', [['all', 'ทุกชั้น']]],
            ['size', 'แสดงรายการต่อหน้า', [10, 25, 50, 100].map((n) => [n, n])],
        ]) {
            const label = node('label', title, controls);
            const select = node('select', undefined, label);
            select.id = type + '-' + suffix;
            select.className = 'form-control';
            for (const [value, text] of options) select.add(new Option(text, value));
            select.onchange = () => {
                controls.dataset.page = '1';
                App.loadTenants();
            };
        }
        button(
            'ก่อนหน้า',
            () => {
                controls.dataset.page = String(Math.max(1, Number(controls.dataset.page) - 1));
                return App.loadTenants();
            },
            controls,
        ).id = type + '-prev';
        button(
            'ถัดไป',
            () => {
                controls.dataset.page = String(Number(controls.dataset.page) + 1);
                return App.loadTenants();
            },
            controls,
        ).id = type + '-next';
        node('span', '', controls).id = type + '-summary';
        $(target).prepend(controls);
    }
    App.visiblePeople = function (type, rows) {
        const floor = $(type + '-floor');
        const selected = floor.value;
        const floors = [...new Set(rows.map((row) => Number(row.floor)))].sort((a, b) => a - b);
        floor.replaceChildren(new Option('ทุกชั้น', 'all'));
        floors.forEach((value) => floor.add(new Option('ชั้น ' + value, value)));
        floor.value = [...floor.options].some((option) => option.value === selected) ? selected : 'all';
        const filtered = rows.filter(
            (row) => floor.value === 'all' || Number(row.floor) === Number(floor.value),
        );
        const size = Number($(type + '-size').value);
        const pages = Math.max(1, Math.ceil(filtered.length / size));
        const controls = $(type + '-filters');
        const page = Math.max(1, Math.min(Number(controls.dataset.page), pages));
        controls.dataset.page = String(page);
        $(type + '-summary').textContent = filtered.length + ' รายการ · หน้า ' + page + ' / ' + pages;
        $(type + '-prev').disabled = page === 1;
        $(type + '-next').disabled = page === pages;
        return filtered.slice((page - 1) * size, page * size);
    };
    App.visibleTenants = function () {
        return this.visiblePeople('tenant', this.tenants);
    };
    App.visibleRegistrations = function () {
        return this.visiblePeople('registration', this.registrations);
    };
    const loadTenants = App.loadTenants;
    App.loadTenants = async function () {
        await loadTenants.call(this);
        this.visibleTenants();
        this.visibleRegistrations();
    };

    App.documentLink = function (doc) {
        const link = node('button', doc.name || doc.document_name || 'เอกสาร');
        link.type = 'button';
        link.className = 'document-link btn btn-outline';
        link.dataset.url = doc.storage_key;
        link.dataset.title = doc.name || 'เอกสาร';
        return link.outerHTML;
    };
    document.addEventListener('click', (event) => {
        const link = event.target.closest('.document-link');
        if (link) App.viewDocPreview(link.dataset.url, link.dataset.title);
    });
    App.viewDocPreview = function (value, title) {
        const url = new URL(value, location.origin);
        if (url.origin !== location.origin || !url.pathname.startsWith('/uploads/'))
            throw Error('เส้นทางเอกสารไม่ถูกต้อง');
        const box = dialog(title || 'เอกสารผู้เช่า');
        const file = node(/\.pdf$/i.test(url.pathname) ? 'iframe' : 'img', undefined, box);
        file.src = url.href;
        file.className = 'document-preview';
        file.title = title || 'เอกสารผู้เช่า';
        if (file.tagName === 'IMG') file.alt = title || 'เอกสารผู้เช่า';
    };
    const review = App.openReviewDocModal;
    App.openReviewDocModal = function (id) {
        review.call(this, id);
        const registration = this.registrations.find((row) => row.registration_id === id);
        if (!registration) return;
        const area = $('review-doc-preview-area');
        area.replaceChildren();
        node('p', registration.full_name + ' · ห้อง ' + registration.room_number, area);
        for (const doc of registration.documents || []) {
            const holder = node('div', undefined, area);
            holder.innerHTML = this.documentLink(doc);
        }
    };

    const loadInvoices = App.loadInvoices;
    App.loadInvoices = async function () {
        await loadInvoices.call(this);
        const canManage =
            this.currentDorm?.access_role === 'owner' || this.currentDorm?.permissions?.can_manage_bills;
        for (const [index, bill] of this.invoices.entries()) {
            const cell = $('invoices-tbody').children[index]?.lastElementChild;
            if (!cell) continue;
            if (bill.dispute_reason)
                node('p', 'ผู้เช่าแจ้งบิลไม่ถูกต้อง · ' + bill.dispute_reason, cell).className =
                    'invoice-dispute';
            if (canManage && bill.payment_status === 'unpaid')
                button('ยกเลิกบิล', () => this.cancelInvoice(bill.bill_id), cell);
        }
    };
    App.cancelInvoice = async function (id) {
        const reason = await DormUI.prompt('เหตุผลยกเลิกใบแจ้งหนี้');
        if (!reason?.trim()) return;
        const result = await this.api('/api/invoices/' + id + '/cancel', {
            method: 'POST',
            body: JSON.stringify({ reason }),
        });
        this.showToast(result.message, 'success');
        this.closeModal('modal-invoice-view');
        await this.loadInvoices();
    };
    const chargePanel = node('section', undefined, $('view-invoices'));
    chargePanel.className = 'panel-card workflow-panel';
    node('h3', 'ค่าใช้จ่ายเพิ่มเติมรายเดือน', chargePanel);
    node(
        'p',
        'เพิ่มรายการที่คิดทุกห้อง เช่น ค่าส่วนกลาง ค่าขยะ หรือค่าอินเทอร์เน็ต ระบบนำไปคำนวณในบิลใหม่ตั้งแต่วันที่มีผล',
        chargePanel,
    );
    button(
        'เพิ่มค่าใช้จ่าย',
        async () => {
            const charge_name = await DormUI.prompt('ชื่อค่าใช้จ่าย');
            if (!charge_name?.trim()) return;
            const amount = await DormUI.prompt('จำนวนเงินต่อห้องต่อเดือน');
            if (amount === null) return;
            if (!amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) < 0)
                throw Error('กรอกจำนวนเงินตั้งแต่ศูนย์ขึ้นไป');
            const effective_from = await DormUI.prompt('วันที่เริ่มใช้ YYYY-MM-DD', DormDates.day());
            if (!effective_from) return;
            const result = await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/charge-types', {
                method: 'POST',
                body: JSON.stringify({
                    charge_name,
                    amount: Number(amount),
                    effective_from,
                    charge_code: 'custom_' + crypto.randomUUID().replaceAll('-', ''),
                }),
            });
            App.showToast(result.message, 'success');
        },
        chargePanel,
    );
    const permissions = App.applyPermissions;
    App.applyPermissions = function () {
        permissions.call(this);
        chargePanel.hidden = this.currentDorm?.access_role !== 'owner';
    };
    const done = $('repair-status-select').querySelector('option[value=done]');
    done.textContent = 'แจ้งซ่อมเสร็จ รอผู้เช่ายืนยันพร้อมรูป';

    const menuPanel = node('section', undefined, $('view-settings'));
    menuPanel.className = 'panel-card workflow-panel';
    node('h3', 'Rich menu ตามบทบาท', menuPanel);
    node(
        'p',
        'เจ้าของและเจ้าหน้าที่ผูก LINE ส่วนตัวได้จากเมนู ผูกเมนู LINE ของฉัน หลังหอเชื่อมต่อ OA พร้อมแล้ว ปุ่มด้านล่างใช้ตั้งเมนูเริ่มต้นสำหรับผู้เช่า',
        menuPanel,
    );
    button(
        'ติดตั้งหรืออัปเดต Rich menu ของหอพัก',
        async () => {
            const confirm = await DormUI.prompt('พิมพ์ ยืนยัน เพื่อใช้เมนูผู้เช่าแทนเมนูเริ่มต้นของ OA นี้');
            if (confirm?.trim() !== 'ยืนยัน') return;
            const result = await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/rich-menu', {
                method: 'POST',
                body: '{}',
            });
            App.showToast(result.message, 'success');
        },
        menuPanel,
    );
    const lineMenuLink = button(
        'ผูกเมนู LINE ของฉัน',
        async () => {
            const result = await App.api('/api/dormitories/' + App.currentDorm.dorm_id + '/line-menu-link', {
                method: 'POST',
                body: '{}',
            });
            const box = dialog('ผูกเมนู LINE ของฉัน');
            node(
                'p',
                'บัญชีที่กำลังผูก · ' +
                    (App.currentUser?.full_name || '') +
                    ' · ' +
                    (result.role === 'owner' ? 'เจ้าของหอพัก' : 'เจ้าหน้าที่'),
                box,
            );
            node('p', 'หอพัก · ' + App.currentDorm.name, box);
            const steps = node('ol', undefined, box);
            steps.className = 'line-account-link-steps';
            for (const text of [
                'เพิ่มเพื่อน LINE OA ของหอพักด้วย LINE ส่วนตัวของคุณ',
                'สแกน QR หรือเปิดลิงก์ด้านล่างบนมือถือ ด้วย LINE บัญชีเดียวกัน',
                'กดยืนยันผูกเมนูของฉันในหน้าที่เปิด แล้วกลับไปดูเมนูในแชต OA',
            ])
                node('li', text, steps);
            node('p', 'เมนูตามสิทธิ์ปัจจุบัน · ' + (result.menu_labels || []).join(' · '), box);
            node(
                'p',
                'ลิงก์ส่วนตัวใช้ได้ 10 นาที เมื่อยืนยันแล้วระบบจะสร้างและผูกเมนูของคุณให้อัตโนมัติ',
                box,
            );
            if (typeof QRCode !== 'undefined')
                new QRCode(node('div', undefined, box), { text: result.url, width: 220, height: 220 });
            const link = node('a', 'เปิดใน LINE บัญชีของฉัน', box);
            link.href = result.url;
            link.className = 'btn btn-primary';
            button('คัดลอกลิงก์ส่วนตัว', () => navigator.clipboard.writeText(result.url), box);
        },
        document.querySelector('.sidebar .menu-section'),
    );
    lineMenuLink.className = 'nav-item';
    lineMenuLink.title = 'ผูกเมนู LINE ของฉัน';
    lineMenuLink.setAttribute('aria-label', lineMenuLink.title);
    lineMenuLink.replaceChildren();
    const lineIcon = node('span', 'link', lineMenuLink);
    lineIcon.className = 'material-symbols-outlined';
    lineIcon.setAttribute('aria-hidden', 'true');
    node('span', lineMenuLink.title, lineMenuLink);
})();
