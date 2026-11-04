/* Compact account controls and live repair updates. */
(() => {
    const $ = (id) => document.getElementById(id),
        node = (tag, text, parent) => {
            const el = document.createElement(tag);
            if (text !== undefined) el.textContent = text;
            if (parent) parent.append(el);
            return el;
        };
    const oldFooter = document.querySelector('.sidebar-footer'),
        chip = document.querySelector('.user-chip');
    const account = node('div');
    account.className = 'account-control';
    chip.before(account);
    const toggle = node('button', undefined, account);
    toggle.type = 'button';
    toggle.className = 'account-toggle';
    toggle.id = 'account-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(chip);
    node('span', '▾', toggle);
    const menu = node('div', undefined, account);
    menu.className = 'account-menu';
    menu.id = 'account-menu';
    menu.hidden = true;
    const current = node('strong', '', menu);
    current.id = 'account-current-dorm';
    const label = node('label', 'เลือกหอพัก', menu);
    const picker = node('select', undefined, label);
    picker.id = 'account-dorm-picker';
    picker.className = 'form-control';
    picker.onchange = () => {
        if (picker.value) App.selectDorm(Number(picker.value));
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
    };
    const selectButton = node('button', 'เลือกหอพักทั้งหมด', menu);
    selectButton.type = 'button';
    selectButton.className = 'btn btn-outline';
    selectButton.onclick = () => {
        menu.hidden = true;
        App.showDormSelectScreen();
    };
    const logout = $('btn-logout');
    if (logout) {
        logout.className = 'btn btn-outline';
        menu.append(logout);
    }
    const dormBox = $('sidebar-dorm-box');
    dormBox?.remove();
    oldFooter?.remove();
    toggle.onclick = () => {
        menu.hidden = !menu.hidden;
        toggle.setAttribute('aria-expanded', String(!menu.hidden));
    };
    document.addEventListener('click', (event) => {
        if (!account.contains(event.target)) {
            menu.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
        }
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            menu.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
        }
    });
    const update = () => {
        current.textContent = App.currentDorm?.name || 'ยังไม่ได้เลือกหอพัก';
        const owner = App.currentDorm?.access_role === 'owner';
        label.hidden = !owner;
        selectButton.hidden = !owner;
        picker.replaceChildren();
        for (const dorm of App.dorms) {
            const option = node('option', dorm.name, picker);
            option.value = dorm.dorm_id;
        }
        picker.value = String(App.currentDorm?.dorm_id || '');
        if (App.currentUser) {
            $('user-display-name').textContent = App.currentUser.full_name || '';
            $('user-display-email').textContent = App.currentUser.email || '';
        }
    };
    const oldHeader = App.updateDormHeaderFooter;
    App.updateDormHeaderFooter = function () {
        oldHeader.call(this);
        update();
    };
    const oldPermissions = App.applyPermissions;
    App.applyPermissions = function () {
        oldPermissions.call(this);
        update();
    };
    for (const input of document.querySelectorAll('input[pattern]'))
        if (input.pattern.includes('[0-5][0-9]')) DormUI.splitTime(input);
    for (const input of document.querySelectorAll('input[type=datetime-local]')) DormUI.splitDateTime(input);
    const previousSwitch = App.switchView;
    let repairTimer;
    App.switchView = function (view) {
        clearInterval(repairTimer);
        previousSwitch.call(this, view);
        if (this.currentView === 'repairs')
            repairTimer = setInterval(() => {
                if (
                    !document.hidden &&
                    !document.querySelector('dialog[open],.modal-overlay.active') &&
                    !this.repairsLoading
                )
                    this.loadRepairs();
            }, 3000);
    };
    const oldRepairs = App.loadRepairs;
    App.loadRepairs = async function () {
        if (this.repairsLoading) return;
        this.repairsLoading = true;
        try {
            await oldRepairs.call(this);
        } finally {
            this.repairsLoading = false;
        }
    };
    const hint = node('small', 'อัปเดตงานปัจจุบันอัตโนมัติทุก 3 วินาที');
    $('repair-state-filter').parentElement.append(hint);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && App.currentView === 'repairs') App.loadRepairs();
    });
    App.promptDialog = DormUI.prompt;
    App.confirmDialog = DormUI.confirm;
})();
