/* Calendar-only values must never be shifted through UTC when selecting a billing month. */
((root) => {
    const day = (value = new Date()) => {
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
        const d = value instanceof Date ? value : new Date(value);
        if (!Number.isFinite(d.getTime())) return '';
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Bangkok',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).formatToParts(d);
        const get = (key) => parts.find((p) => p.type === key).value;
        return get('year') + '-' + get('month') + '-' + get('day');
    };
    const month = (value = new Date()) =>
        typeof value === 'string' && /^\d{4}-\d{2}$/.test(value) ? value : day(value).slice(0, 7);
    const label = (value) => {
        const [year, m, d] = day(value).split('-').map(Number);
        return year ? d + '/' + m + '/' + (year + 543) : '—';
    };
    const squareCrop = (width, height) => {
        const size = Math.min(width, height);
        return { sx: (width - size) / 2, sy: (height - size) / 2, size };
    };
    root.DormDates = { day, month, label, squareCrop };
    const notice = (message, { ask = false, initial = '', confirm = false } = {}) =>
        new Promise((resolve) => {
            const box = document.createElement('dialog');
            box.className = 'workflow-dialog message-dialog';
            const text = document.createElement('p');
            text.textContent = message;
            box.append(text);
            let input;
            if (ask) {
                input = document.createElement('textarea');
                input.className = 'form-control';
                input.value = initial;
                input.rows = 3;
                box.append(input);
            }
            let result = null;
            const finish = (value) => {
                result = value;
                box.close();
            };
            for (const [title, value] of [['ตกลง', true], ...(ask || confirm ? [['ยกเลิก', false]] : [])]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-outline';
                button.textContent = title;
                button.onclick = () => finish(value ? (ask ? input.value : true) : ask ? null : false);
                box.append(button);
            }
            box.onclose = () => {
                box.remove();
                resolve(result);
            };
            document.body.append(box);
            box.showModal();
            input?.focus();
        });
    function splitTime(input) {
        if (input.dataset.splitClock) return { wrap: input, fields: [input] };
        input.dataset.splitClock = '1';
        input.type = 'text';
        input.classList.add('form-control', 'compact-time');
        input.inputMode = 'numeric';
        input.placeholder = '14:30';
        input.pattern = '([01][0-9]|2[0-3]):[0-5][0-9]';
        input.maxLength = 5;
        input.autocomplete = 'off';
        input.title = 'เวลา เช่น 14:30';
        if (!input.labels?.length && !input.hasAttribute('aria-label'))
            input.setAttribute('aria-label', 'เวลา');
        input.addEventListener(
            'input',
            () => {
                const value = input.value;
                if (/^\d{3,4}$/.test(value)) input.value = value.slice(0, 2) + ':' + value.slice(2);
            },
            true,
        );
        input.addEventListener('blur', () => {
            const parts = /^(\d{1,2}):(\d{1,2})$/.exec(input.value.trim());
            if (parts && Number(parts[1]) < 24 && Number(parts[2]) < 60) {
                input.value = parts[1].padStart(2, '0') + ':' + parts[2].padStart(2, '0');
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
        return { wrap: input, fields: [input] };
    }
    function splitDateTime(input) {
        if (input.dataset.splitDateTime) return;
        input.dataset.splitDateTime = '1';
        const initial = input.value,
            required = input.required;
        input.type = 'hidden';
        const wrap = document.createElement('div');
        wrap.className = 'split-date-time';
        input.after(wrap);
        const date = document.createElement('input');
        date.type = 'date';
        date.className = 'form-control';
        date.required = required;
        date.setAttribute('aria-label', 'วันที่');
        const time = document.createElement('input');
        time.type = 'text';
        wrap.append(date, time);
        const clock = splitTime(time);
        clock.fields.forEach((field) => (field.required = required));
        const sync = () => {
            input.value =
                date.value && time.value && time.checkValidity()
                    ? date.value + 'T' + time.value + ':00+07:00'
                    : '';
        };
        date.oninput = sync;
        time.addEventListener('input', sync);
        if (initial) {
            date.value = initial.slice(0, 10);
            time.value = initial.slice(11, 16);
            sync();
        }
    }
    root.DormUI = {
        notice: (message) => notice(message),
        prompt: (message, initial = '') => notice(message, { ask: true, initial }),
        confirm: (message) => notice(message, { confirm: true }),
        splitTime,
        splitDateTime,
    };
})(globalThis);
