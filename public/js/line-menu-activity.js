/* Rich menu installation, personal LINE linking, history, and pending-work badges. */
(() => {
    const node = (tag, text, parent) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        parent?.append(el);
        return el;
    };
    const button = (label, parent, action) => {
        const el = node('button', label, parent);
        el.type = 'button';
        el.className = 'btn btn-outline';
        el.onclick = async () => {
            if (el.disabled) return;
            el.disabled = true;
            try {
                await action();
            } catch (e) {
                App.showToast(e.message, 'error');
            } finally {
                el.disabled = false;
            }
        };
        return el;
    };
    const confirmAction = (title, message) => App.confirmDialog(title + '\n' + message);
    const api = (suffix, options = {}) =>
        App.api('/api/dormitories/' + App.currentDorm.dorm_id + suffix, options);
    const modal = (title) => {
        const box = node('dialog');
        box.className = 'workflow-dialog line-menu-dialog';
        node('h3', title, box);
        button('ปิด', box, () => box.close());
        box.addEventListener('close', () => box.remove());
        document.body.append(box);
        box.showModal();
        return box;
    };
    const connectionPanel = document.getElementById('line-connection-panel');
    const panel = node('div', undefined, connectionPanel);
    panel.className = 'rich-menu-controls';
    node('h4', 'Rich Menu ใน LINE OA', panel);
    node(
        'p',
        'ผู้เพิ่มเพื่อนใหม่ใช้เมนูลงทะเบียน เมื่ออนุมัติการเข้าพักแล้วระบบเปลี่ยนเป็นเมนูสมาชิก',
        panel,
    );
    const state = node('p', '', panel);
    state.setAttribute('role', 'status');
    const previews = node('div', undefined, panel);
    previews.className = 'rich-menu-previews';
    for (const [kind, label] of [
        ['guest', 'ก่อนลงทะเบียน'],
        ['member', 'ผู้เช่าที่อนุมัติแล้ว'],
        ['owner', 'เจ้าของ / เจ้าหน้าที่'],
    ]) {
        const figure = node('figure', undefined, previews);
        const image = node('img', undefined, figure);
        image.src = '/images/rich-menu/' + kind + '.png?v=20261124-member-v2';
        image.alt = label;
        node('figcaption', label, figure);
    }
    const controls = node('div', undefined, panel);
    controls.className = 'line-menu-buttons';
    const install = async (kind) => {
        if (
            !(await confirmAction(
                'ติดตั้ง Rich Menu',
                kind === 'tenants'
                    ? 'ตั้งเมนูลงทะเบียนเป็นเมนูเริ่มต้นของ OA นี้ และปรับเมนูผู้เช่าที่อนุมัติแล้วใช่หรือไม่?'
                    : 'ติดตั้งเมนูทางลัดสำหรับเจ้าของและเจ้าหน้าที่ของหอพักนี้ใช่หรือไม่?',
            ))
        )
            return;
        const data = await api('/rich-menu/install', { method: 'POST', body: JSON.stringify({ kind }) });
        App.showToast(data.message, data.pending ? 'warning' : 'success');
        await loadMenuStatus();
    };
    const tenantsButton = button('ติดตั้ง Rich Menu ให้ผู้เช่า', controls, () => install('tenants'));
    const teamButton = button('ติดตั้งให้เจ้าหน้าที่และเจ้าของ', controls, () => install('team'));
    tenantsButton.id = 'install-tenant-rich-menu';
    teamButton.id = 'install-team-rich-menu';
    button('ผูก LINE ของฉัน', controls, () => App.openPersonalLine());
    node(
        'p',
        'เจ้าของและเจ้าหน้าที่แต่ละคนต้องเข้าสู่เว็บ แล้วกด “ผูก LINE ของฉัน” ด้วยบัญชีของตนเอง เมนูนี้เป็นทางลัดและยังต้องเข้าสู่ระบบตามปกติ',
        panel,
    );
    async function loadMenuStatus() {
        if (App.currentDorm?.access_role !== 'owner') return;
        const dorm = App.currentDorm.dorm_id;
        const data = await api('/rich-menu');
        if (App.currentDorm?.dorm_id !== dorm) return;
        state.textContent =
            (data.tenants ? '✓ เมนูผู้เช่าติดตั้งแล้ว' : '○ ยังไม่ติดตั้งเมนูผู้เช่า') +
            ' · ' +
            (data.team ? '✓ เมนูเจ้าของ/เจ้าหน้าที่ติดตั้งแล้ว' : '○ ยังไม่ติดตั้งเมนูเจ้าของ/เจ้าหน้าที่');
        state.className = data.tenants && data.team ? 'line-menu-ready' : '';
        tenantsButton.disabled = teamButton.disabled = !data.ready;
        if (!data.ready) state.textContent += ' · เชื่อมต่อ OA และทดสอบให้ครบก่อน';
    }
    const oldStatus = App.loadLineConnectionStatus;
    App.loadLineConnectionStatus = async function () {
        await oldStatus.call(this);
        try {
            await loadMenuStatus();
        } catch (e) {
            state.textContent = e.message;
        }
    };
    App.openPersonalLine = async function () {
        if (!this.currentDorm) return;
        const dorm = this.currentDorm.dorm_id;
        const box = modal('ผูก LINE ของฉันกับหอพัก');
        node('p', 'หอพัก: ' + this.currentDorm.name, box);
        node(
            'p',
            'ใช้บัญชี LINE ของตนเองเพิ่มเพื่อน OA นี้ แล้วส่งรหัสใช้ครั้งเดียวด้านล่าง ห้ามส่งรหัสให้คนอื่น',
            box,
        );
        const status = node('p', 'กำลังตรวจสอบ…', box);
        status.setAttribute('role', 'status');
        const output = node('div', undefined, box);
        const actions = node('div', undefined, box);
        actions.className = 'line-menu-buttons';
        const refresh = async () => {
            if (App.currentDorm?.dorm_id !== dorm || !box.open) {
                box.close();
                return;
            }
            const data = await App.api('/api/dormitories/' + dorm + '/line-menu/me');
            if (!box.open) return;
            status.textContent = data.bound
                ? data.applied
                    ? '✓ ผูกบัญชีและเปิดเมนูเจ้าของ/เจ้าหน้าที่แล้ว'
                    : '✓ ผูกบัญชีแล้ว · ' +
                      (data.menu_ready ? 'รอปรับเมนูจาก LINE' : 'รอเจ้าของติดตั้งเมนูเจ้าของ/เจ้าหน้าที่')
                : data.binding_error || 'ยังไม่ได้ผูกบัญชี LINE';
            status.className = data.bound ? 'line-menu-ready' : '';
            const oa = box.querySelector('.personal-line-oa');
            if (!oa)
                node(
                    'p',
                    'ส่งรหัสไปที่ OA: ' + (data.basic_id || 'กรุณาให้เจ้าของเชื่อมต่อ OA ก่อน'),
                    box,
                ).className = 'personal-line-oa';
            if (data.bound) output.replaceChildren();
        };
        button('สร้างรหัสผูก LINE (ใช้ได้ 10 นาที)', actions, async () => {
            const data = await api('/line-menu/me', { method: 'POST', body: '{}' });
            output.replaceChildren();
            const code = node('textarea', undefined, output);
            code.readOnly = true;
            code.value = data.message;
            code.className = 'form-control line-binding-code';
            code.setAttribute('aria-label', 'รหัสผูก LINE');
            button('คัดลอกข้อความ', output, async () => {
                await navigator.clipboard.writeText(data.message);
                App.showToast('คัดลอกแล้ว นำไปส่งในแชต OA ของหอพัก', 'success');
            });
        });
        button('ตรวจสอบการผูกบัญชี', actions, refresh);
        button('ยกเลิกการผูก LINE', actions, async () => {
            if (
                !(await confirmAction(
                    'ยกเลิกผูกบัญชี',
                    'ยกเลิก LINE ที่ผูกกับบัญชีของคุณในหอพักนี้ใช่หรือไม่?',
                ))
            )
                return;
            await api('/line-menu/me', { method: 'DELETE' });
            output.replaceChildren();
            await refresh();
        });
        await refresh();
        const timer = setInterval(() => refresh().catch(() => {}), 5000);
        box.addEventListener('close', () => clearInterval(timer), { once: true });
    };
    const personal = button(
        'ผูก LINE ของฉัน',
        document.getElementById('account-menu') ||
            document.querySelector('.sidebar-footer') ||
            document.querySelector('.sidebar'),
        () => App.openPersonalLine(),
    );
    personal.id = 'bind-personal-line';
    personal.classList.add('nav-item');
    const views = {
        dashboard: null,
        rooms: 'rooms',
        tenants: 'tenants',
        meters: 'meters',
        invoices: 'invoices',
        payments: 'payments',
        repairs: 'repairs',
        staff: 'staff',
        settings: 'settings',
    };
    for (const [view, module] of Object.entries(views)) {
        const section = document.getElementById('view-' + view);
        if (!section) continue;
        const bar = node('div');
        bar.className = 'activity-toolbar';
        // Keep the repair grid's original main/calendar columns intact.
        const content = section.querySelector(':scope > .repair-main') || section;
        content.prepend(bar);
        button('ประวัติการทำรายการ', bar, () => openHistory(module));
    }
    async function openHistory(module) {
        const dorm = App.currentDorm.dorm_id;
        const box = modal('ประวัติการทำรายการ');
        node('p', 'แสดงรายการที่บันทึกตั้งแต่ปรับปรุงระบบครั้งนี้ โดยระบุผู้ทำรายการและเวลา', box);
        const list = node('div', undefined, box);
        list.className = 'activity-list';
        let before = null;
        const more = button('โหลดเพิ่มเติม', box, load);
        async function load() {
            if (App.currentDorm?.dorm_id !== dorm) {
                box.close();
                return;
            }
            const params = new URLSearchParams();
            if (module) params.set('module', module);
            if (before) params.set('before', before);
            const data = await App.api('/api/dormitories/' + dorm + '/activity?' + params);
            if (!box.open) return;
            if (!before && !data.activities.length) node('p', 'ยังไม่มีประวัติการทำรายการในส่วนนี้', list);
            for (const item of data.activities) {
                const row = node('article', undefined, list);
                row.className = 'activity-item';
                node('strong', item.summary, row);
                node('p', item.actor_name + ' · ' + new Date(item.created_at).toLocaleString('th-TH'), row);
                if (item.fields?.length) node('p', 'รายการที่เกี่ยวข้อง: ' + item.fields.join(', '), row);
                for (const [key, value] of Object.entries(item.changes || {}))
                    node('p', key + ': ' + String(value), row);
            }
            before = data.next_before;
            more.hidden = !before;
        }
        await load();
    }
    const badgeNames = {
        registrations: ['.nav-item[data-view="tenants"]', 'pending-reg-badge'],
        payments: ['.nav-item[data-view="payments"]', 'pending-payments-badge'],
        repairs: ['.nav-item[data-view="repairs"]', 'pending-repairs-badge'],
    };
    for (const [key, [selector, id]] of Object.entries(badgeNames)) {
        let el = document.getElementById(id);
        if (!el) el = node('span', '0', document.querySelector(selector));
        el.id = id;
        el.className = 'badge pending-work-badge';
        el.hidden = true;
        el.dataset.workCount = key;
    }
    const tabBadge = node('span', '0', document.getElementById('tab-pending-tenants'));
    tabBadge.className = 'badge pending-work-badge';
    tabBadge.hidden = true;
    tabBadge.dataset.workCount = 'registrations';
    let inFlight = null;
    const clearBadges = () =>
        document.querySelectorAll('[data-work-count]').forEach((el) => {
            el.hidden = true;
            el.style.display = 'none';
            el.textContent = '0';
        });
    async function counts() {
        const dorm = App.currentDorm?.dorm_id,
            token = App.token;
        if (!dorm || !token) {
            clearBadges();
            return;
        }
        const key = dorm + ':' + token;
        if (inFlight === key) return;
        inFlight = key;
        try {
            const data = await api('/work-counts', { quietError: true });
            if (App.currentDorm?.dorm_id !== dorm || App.token !== token) return;
            document.querySelectorAll('[data-work-count]').forEach((el) => {
                const count = Number(data.counts[el.dataset.workCount]) || 0;
                el.textContent = count > 99 ? '99+' : String(count);
                el.hidden = !count;
                el.style.display = count ? 'inline-flex' : 'none';
                el.setAttribute('aria-label', 'รอดำเนินการ ' + count + ' รายการ');
            });
        } catch {
            if (App.currentDorm?.dorm_id === dorm) clearBadges();
        } finally {
            if (inFlight === key) inFlight = null;
        }
    }
    const show = App.showAppLayout;
    App.showAppLayout = function () {
        clearBadges();
        const result = show.call(this);
        counts();
        return result;
    };
    const logout = App.logout;
    App.logout = function () {
        clearBadges();
        return logout.call(this);
    };
    const originalApi = App.api;
    App.api = async function (url, options = {}) {
        const result = await originalApi.call(this, url, options);
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(options.method?.toUpperCase())) counts();
        return result;
    };
    const loadTenants = App.loadTenants;
    App.loadTenants = async function (...args) {
        const result = await loadTenants.apply(this, args);
        counts();
        return result;
    };
    setInterval(() => {
        if (!document.hidden && document.getElementById('app-layout')?.style.display !== 'none') counts();
    }, 15000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) counts();
    });
})();
