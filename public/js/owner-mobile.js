/* Owner payment filters and mobile navigation; permissions remain enforced by the existing API. */
(() => {
    const $ = (id) => document.getElementById(id);
    const node = (tag, text, parent) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        parent?.append(el);
        return el;
    };
    document.documentElement.classList.add('owner-ui');
    const controls = node('div');
    controls.id = 'payment-filters';
    controls.className = 'people-filters payment-filters';
    controls.dataset.page = '1';
    const month = $('payment-cycle-input').closest('label');
    month.after(controls);
    const fields = {};
    for (const [id, title, options] of [
        ['floor', 'ชั้น', [['all', 'ทุกชั้น']]],
        [
            'status',
            'สถานะ',
            [
                ['all', 'ทั้งหมด'],
                ['pending', 'รอตรวจสอบ'],
                ['verified', 'ยืนยันแล้ว'],
                ['rejected', 'ปฏิเสธสลิป'],
            ],
        ],
        ['size', 'รายการต่อหน้า', [10, 25, 50, 100].map((n) => [n, n])],
    ]) {
        const label = node('label', title, controls);
        const input = node('select', undefined, label);
        input.id = 'payment-' + id;
        input.className = 'form-control';
        for (const [value, text] of options) {
            const option = node('option', text, input);
            option.value = value;
        }
        fields[id] = input;
        input.onchange = () => {
            controls.dataset.page = '1';
            App.renderPayments();
        };
    }
    const label = node('label', 'ค้นหาห้องหรือผู้เช่า', controls);
    const search = node('input', undefined, label);
    search.id = 'payment-search';
    search.type = 'search';
    search.className = 'form-control';
    search.placeholder = 'เช่น 202 หรือชื่อผู้เช่า';
    search.oninput = () => {
        controls.dataset.page = '1';
        App.renderPayments();
    };
    const count = node('p');
    count.id = 'payment-result-count';
    count.setAttribute('aria-live', 'polite');
    controls.after(count);
    const paging = node('div', undefined, $('view-payments'));
    paging.className = 'workflow-actions payment-pagination';
    const previous = node('button', 'ก่อนหน้า', paging);
    const page = node('span', undefined, paging);
    page.id = 'payment-page';
    const next = node('button', 'ถัดไป', paging);
    for (const [button, step] of [
        [previous, -1],
        [next, 1],
    ]) {
        button.type = 'button';
        button.className = 'btn btn-outline';
        button.onclick = () => {
            controls.dataset.page = Number(controls.dataset.page) + step;
            App.renderPayments();
        };
    }
    App.refreshPaymentFloors = function () {
        const prior = fields.floor.value;
        fields.floor.replaceChildren();
        for (const [value, title] of [
            ['all', 'ทุกชั้น'],
            ...[...new Set(this.payments.map((p) => p.floor).filter((v) => v != null))]
                .sort((a, b) => a - b)
                .map((v) => [v, 'ชั้น ' + v]),
        ]) {
            node('option', title, fields.floor).value = value;
        }
        fields.floor.value = [...fields.floor.options].some((o) => o.value === prior) ? prior : 'all';
        controls.dataset.page = '1';
    };
    App.visiblePayments = function () {
        const query = search.value.trim().toLocaleLowerCase('th-TH');
        const items = this.payments.filter(
            (p) =>
                (fields.floor.value === 'all' || String(p.floor) === fields.floor.value) &&
                (fields.status.value === 'all' || p.verify_status === fields.status.value) &&
                (!query ||
                    [p.room_number, p.tenant_name].some((v) =>
                        String(v || '')
                            .toLocaleLowerCase('th-TH')
                            .includes(query),
                    )),
        );
        const size = Number(fields.size.value);
        const pages = Math.max(1, Math.ceil(items.length / size));
        const current = Math.max(1, Math.min(pages, Number(controls.dataset.page) || 1));
        controls.dataset.page = current;
        previous.disabled = current === 1;
        next.disabled = current === pages;
        page.textContent = 'หน้า ' + current + ' / ' + pages;
        count.textContent =
            'พบ ' + items.length + ' รายการ จาก ' + this.payments.length + ' รายการในรอบเดือน';
        return items.slice((current - 1) * size, current * size);
    };
    App.paymentDateTime = function (value) {
        const date = new Date(value);
        if (!value || Number.isNaN(date.getTime())) return '—';
        const day = date.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' });
        const time = date.toLocaleTimeString('th-TH', {
            timeZone: 'Asia/Bangkok',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
        });
        return '<time class="payment-date">' + day + '<span>' + time + ' น.</span></time>';
    };
    const mobile = matchMedia('(max-width: 600px)');
    const placeToggle = () => {
        const toggle = $('toggle-sidebar');
        if (mobile.matches) $('app-layout').append(toggle);
        else $('owner-sidebar').prepend(toggle);
    };
    mobile.addEventListener?.('change', placeToggle);
    placeToggle();
    const backdrop = node('button', undefined, $('app-layout'));
    backdrop.className = 'owner-sidebar-backdrop';
    backdrop.type = 'button';
    backdrop.setAttribute('aria-label', 'ปิดเมนูนำทาง');
    const closeSidebar = () => {
        if (!$('app-layout').classList.contains('sidebar-collapsed')) $('toggle-sidebar').click();
    };
    backdrop.onclick = closeSidebar;
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && matchMedia('(max-width: 600px)').matches) closeSidebar();
    });
})();
