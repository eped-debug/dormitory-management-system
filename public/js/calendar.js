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
        if (input.dataset.splitClock) return;
        input.dataset.splitClock = '1';
        const initial = input.value;
        input.type = 'hidden';
        const wrap = document.createElement('div');
        wrap.className = 'split-clock time-wheel';
        input.after(wrap);
        const fields = ['ชั่วโมง', 'นาที'].map((title, index) => {
            const group = document.createElement('div');
            const label = document.createElement('span');
            label.textContent = title;
            const field = document.createElement('select');
            field.size = 3;
            field.disabled = input.disabled;
            const blank = document.createElement('option');
            blank.value = '';
            blank.textContent = '—';
            blank.disabled = true;
            blank.selected = true;
            field.append(blank);
            for (let n = 0; n < (index ? 60 : 24); n++) {
                const option = document.createElement('option');
                option.value = String(n).padStart(2, '0');
                option.textContent = option.value;
                field.append(option);
            }
            field.className = 'form-control';
            field.setAttribute('aria-label', title);
            group.append(label, field);
            wrap.append(group);
            if (index === 0) {
                const colon = document.createElement('span');
                colon.textContent = ':';
                colon.className = 'clock-colon';
                wrap.append(colon);
            }
            return field;
        });
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        const render = (value) => {
            const parts = /^(\d{1,2}):(\d{2})/.exec(value || '');
            fields[0].value = parts ? parts[1] : '';
            fields[1].value = parts ? parts[2] : '';
        };
        Object.defineProperty(input, 'value', {
            configurable: true,
            get() {
                return descriptor.get.call(input);
            },
            set(value) {
                descriptor.set.call(input, value);
                render(value);
            },
        });
        const sync = () => {
            const valid = fields.every((field) => field.value !== '' && field.checkValidity());
            descriptor.set.call(
                input,
                valid ? fields.map((field) => String(Number(field.value)).padStart(2, '0')).join(':') : '',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        fields.forEach((field) => {
            field.oninput = sync;
            field.onchange = sync;
            field.onblur = () => {
                if (field.value !== '') field.value = String(Number(field.value)).padStart(2, '0');
            };
        });
        render(initial);
        return { wrap, fields };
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
            input.value = date.value && time.value ? date.value + 'T' + time.value + ':00+07:00' : '';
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
