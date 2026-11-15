/* Consistent LIFF selectors and dialogs; native fields retain values and form validation. */
(() => {
    document.documentElement.classList.add('liff-ui');
    const instances = new WeakMap();
    let opened = null;
    let serial = 0;
    const icon = (text) => {
        const span = document.createElement('span');
        span.className = 'material-symbols-outlined';
        span.textContent = text;
        span.setAttribute('aria-hidden', 'true');
        return span;
    };
    function decorateDialog(box) {
        if (box.dataset.touchDialog) return;
        box.dataset.touchDialog = '1';
        let header = box.querySelector(':scope > .dialog-heading');
        if (!header) {
            header = document.createElement('div');
            header.className = 'dialog-heading';
            let title = box.querySelector(':scope > h3');
            if (!title) {
                title = document.createElement('h3');
                title.textContent = 'ข้อความจากหอพัก';
            }
            header.append(title);
            box.prepend(header);
        }
        for (const button of box.querySelectorAll(':scope > button, :scope > .dialog-heading > button'))
            if (button.textContent.trim() === 'ปิด') button.remove();
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'btn dialog-cancel-icon';
        close.setAttribute('aria-label', 'ปิดหน้าต่าง');
        close.append(icon('cancel'));
        close.onclick = () => box.close();
        header.append(close);
        for (const parent of [box, ...box.querySelectorAll('form')]) {
            const buttons = [...parent.children].filter((el) => el.tagName === 'BUTTON');
            if (!buttons.length) continue;
            const actions = document.createElement('div');
            actions.className = 'dialog-actions';
            buttons[0].before(actions);
            let cancel = buttons.find((b) => b.textContent.trim() === 'ยกเลิก');
            if (
                !cancel &&
                (parent.tagName === 'FORM' || buttons.some((b) => b.textContent.includes('ถ่ายภาพ')))
            ) {
                cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'btn btn-outline';
                cancel.textContent = 'ยกเลิก';
                cancel.onclick = () => box.close();
            }
            if (cancel) actions.append(cancel);
            for (const button of buttons) if (button !== cancel) actions.append(button);
        }
    }
    function enhance(select) {
        if (instances.has(select) || select.multiple || select.size > 1) return;
        const wrap = document.createElement('div');
        wrap.className = 'liff-select';
        select.before(wrap);
        wrap.append(select);
        select.classList.add('liff-native-select');
        select.tabIndex = -1;
        select.setAttribute('aria-hidden', 'true');
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'liff-select-trigger';
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const label = document.createElement('span');
        label.className = 'liff-select-label';
        trigger.append(label, icon('expand_more'));
        wrap.append(trigger);
        const panel = document.createElement('div');
        panel.id = 'liff-options-' + ++serial;
        panel.className = 'liff-select-panel';
        panel.setAttribute('role', 'listbox');
        panel.hidden = true;
        trigger.setAttribute('aria-controls', panel.id);
        let active = -1;
        const options = () => [...select.options];
        const name = () =>
            select.getAttribute('aria-label') ||
            select.labels?.[0]?.textContent.trim() ||
            select.closest('.form-group')?.querySelector('label')?.textContent.trim() ||
            'เลือกรายการ';
        const sync = () => {
            label.textContent = select.options[select.selectedIndex]?.textContent || 'เลือกรายการ';
            trigger.disabled = select.disabled;
            trigger.setAttribute('aria-label', name() + ': ' + label.textContent);
            trigger.setAttribute('aria-required', String(select.required));
            trigger.querySelector('.priority-dot')?.remove();
            if (select.id === 'repair-priority') {
                const dot = document.createElement('span');
                dot.className = 'priority-dot ' + select.value;
                trigger.prepend(dot);
            }
            if (select.disabled) close();
        };
        const close = () => {
            if (!panel.hidden) {
                panel.hidden = true;
                panel.remove();
            }
            trigger.setAttribute('aria-expanded', 'false');
            trigger.removeAttribute('aria-activedescendant');
            if (opened?.trigger === trigger) opened = null;
        };
        const mark = (index) => {
            active = index;
            [...panel.children].forEach((row, i) => row.classList.toggle('is-active', i === index));
            const row = panel.children[index];
            if (row) {
                trigger.setAttribute('aria-activedescendant', row.id);
                if (row.offsetTop < panel.scrollTop) panel.scrollTop = row.offsetTop;
                else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight)
                    panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight;
            }
        };
        const choose = (index) => {
            const option = options()[index];
            if (!option || option.disabled || option.parentElement.disabled) return;
            select.selectedIndex = index;
            select.dispatchEvent(new Event('input', { bubbles: true }));
            select.dispatchEvent(new Event('change', { bubbles: true }));
            sync();
            close();
            trigger.focus();
        };
        const open = () => {
            if (select.disabled) return;
            opened?.close();
            sync();
            panel.replaceChildren();
            options().forEach((option, index) => {
                const row = document.createElement('div');
                row.className = 'liff-select-option';
                row.id = panel.id + '-' + index;
                row.setAttribute('role', 'option');
                row.setAttribute('aria-selected', String(option.selected));
                row.setAttribute(
                    'aria-disabled',
                    String(option.disabled || option.parentElement.disabled || false),
                );
                row.hidden = option.hidden;
                if (select.id === 'repair-priority') {
                    const dot = document.createElement('span');
                    dot.className = 'priority-dot ' + option.value;
                    row.append(dot);
                }
                row.append(document.createTextNode(option.textContent));
                row.onmousedown = (event) => event.preventDefault();
                row.onclick = () => choose(index);
                panel.append(row);
            });
            (select.closest('dialog') || document.body).append(panel);
            panel.hidden = false;
            const rect = trigger.getBoundingClientRect();
            const viewport = window.visualViewport?.height || window.innerHeight;
            const below = viewport - rect.bottom - 12;
            const up = below < 160 && rect.top > below;
            const height = Math.min(280, Math.max(80, up ? rect.top - 12 : below));
            panel.style.width = Math.min(rect.width, window.innerWidth - 24) + 'px';
            panel.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - rect.width - 12)) + 'px';
            panel.style.maxHeight = height + 'px';
            panel.style.top =
                (up ? Math.max(12, rect.top - Math.min(height, panel.scrollHeight)) : rect.bottom + 4) + 'px';
            trigger.setAttribute('aria-expanded', 'true');
            opened = { trigger, panel, close };
            mark(select.selectedIndex);
        };
        trigger.onclick = () => (panel.hidden ? open() : close());
        trigger.onkeydown = (event) => {
            const valid = options()
                .map((o, i) => (!o.disabled && !o.hidden && !o.parentElement.disabled ? i : -1))
                .filter((i) => i >= 0);
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
                if (panel.hidden) open();
                const prior = valid.indexOf(active);
                const index =
                    event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? valid.length - 1
                          : Math.max(
                                0,
                                Math.min(valid.length - 1, prior + (event.key === 'ArrowDown' ? 1 : -1)),
                            );
                mark(valid[index]);
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (panel.hidden) open();
                else choose(active);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                close();
            } else if (event.key === 'Tab') close();
            else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
                const index = valid.find((i) =>
                    options()[i].textContent.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()),
                );
                if (index !== undefined) {
                    if (panel.hidden) open();
                    mark(index);
                }
            }
        };
        select.addEventListener('change', sync);
        select.addEventListener('invalid', (event) => {
            event.preventDefault();
            trigger.focus();
            open();
        });
        select.form?.addEventListener('reset', () => queueMicrotask(sync));
        const observer = new MutationObserver(() => {
            sync();
            if (!panel.hidden) open();
        });
        observer.observe(select, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['disabled', 'selected', 'hidden', 'required'],
        });
        select.closest('dialog')?.addEventListener('close', close);
        instances.set(select, { sync });
        sync();
    }
    function scan(root) {
        if (!document?.body) return;
        if (root.nodeType !== 1 && root !== document) return;
        if (root.matches?.('select')) enhance(root);
        root.querySelectorAll('select').forEach(enhance);
        if (root.matches?.('dialog')) decorateDialog(root);
        root.querySelectorAll('dialog').forEach(decorateDialog);
    }
    document.addEventListener('pointerdown', (event) => {
        if (opened && !opened.trigger.contains(event.target) && !opened.panel.contains(event.target))
            opened.close();
    });
    document.addEventListener(
        'scroll',
        (event) => {
            if (opened && !opened.panel.contains(event.target)) opened.close();
        },
        true,
    );
    window.addEventListener('resize', () => opened?.close());
    new MutationObserver((changes) => changes.forEach((change) => change.addedNodes.forEach(scan))).observe(
        document.body,
        { childList: true, subtree: true },
    );
    scan(document);
})();
