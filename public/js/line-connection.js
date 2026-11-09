/* Owner-only, per-dorm onboarding. Credentials are never saved in browser storage. */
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
        el.onclick = async () => {
            if (el.disabled) return;
            el.disabled = true;
            try {
                await callback();
            } catch (error) {
                App.showToast(error.message, 'error');
            } finally {
                el.disabled = false;
            }
        };
        return el;
    };
    const field = (parent, label, type = 'text') => {
        const wrap = node('label', label, parent);
        const input = node('input', undefined, wrap);
        input.type = type;
        input.className = 'form-control';
        input.autocomplete = 'off';
        return input;
    };
    App.lineRequest = async function (dorm, path = '', body, method) {
        const response = await fetch('/api/dormitories/' + dorm + '/line-connection' + path, {
            method: method || (body ? 'POST' : 'GET'),
            headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        if (!response.ok) {
            const error = Error(data.error || data.message || 'เชื่อมต่อไม่สำเร็จ');
            error.data = data;
            throw error;
        }
        return data;
    };
    const card = node('section');
    card.className = 'panel-card line-setup-card';
    card.id = 'line-connection-panel';
    node('h3', 'LINE OA ของหอพักนี้', card);
    const summary = node('p', 'ยังไม่ได้ตรวจสถานะ', card);
    const legacy = $('set-line-channel-id');
    legacy.closest('.form-group').before(card);
    for (const prefix of ['set', 'wiz'])
        for (const suffix of ['channel-id', 'channel-secret', 'channel-token', 'liff-id']) {
            $(prefix + '-line-' + suffix)
                ?.closest('.form-group')
                ?.setAttribute('hidden', '');
        }
    const launch = button('เชื่อมต่อ / ตรวจสอบ LINE OA', () => App.openLineConnection(), card);
    launch.id = 'open-line-connection';
    App.loadLineConnectionStatus = async function () {
        if (!this.currentDorm || this.currentDorm.access_role !== 'owner') {
            card.hidden = true;
            return;
        }
        card.hidden = false;
        const state = await this.lineRequest(this.currentDorm.dorm_id);
        summary.textContent = state.ready
            ? 'เชื่อมต่อแล้ว · ' + state.connection.bot.name + ' (' + state.connection.bot.basic_id + ')'
            : state.configured
              ? 'บันทึก OA แล้ว · ยังต้องตรวจ Webhook / บัญชีบนมือถือ'
              : state.legacy
                ? 'พบข้อมูล OA เดิม กรุณาตรวจยืนยันผ่านตัวช่วยเพื่อเก็บ LIFF แยกหอพัก'
                : 'ยังไม่ได้เชื่อมต่อ OA ของหอพักนี้';
    };
    const oldLoad = App.loadSettings;
    App.loadSettings = async function () {
        await oldLoad.call(this);
        try {
            await this.loadLineConnectionStatus();
        } catch (error) {
            summary.textContent = error.message;
        }
    };
    App.enhanceLineGuide = function (dialog, { step1, step2, step3, step4, info, stateBox, refresh }) {
        const guides = [
            [
                'เปิด Messaging API ให้ OA',
                [
                    'เข้า LINE Official Account Manager ด้วยบัญชีที่เป็นผู้ดูแล OA แล้วเลือก OA ของหอพักนี้',
                    'ไปที่ ตั้งค่า (Settings) → Messaging API → เปิดใช้ Messaging API',
                    'หากใช้งานครั้งแรก ให้กรอกชื่อและอีเมลสำหรับลงทะเบียนผู้พัฒนาตามหน้าจอ LINE',
                    'เมื่อถาม Provider ให้สร้าง Provider ใหม่ในชื่อเจ้าของหรือกิจการหอพัก หากมี Provider ของกิจการอยู่แล้วให้เลือกอันเดิม',
                    'ตรวจชื่อ Provider ให้ถูกต้องก่อนยืนยัน เพราะ LINE ไม่ให้ย้าย Channel ไป Provider อื่นภายหลัง',
                ],
                'https://manager.line.biz/',
                'เปิด LINE Official Account Manager',
            ],
            [
                'จดข้อมูล Provider และ Messaging API',
                [
                    'เข้า LINE Developers Console ด้วยบัญชีเดียวกับที่เปิด Messaging API',
                    'เลือก Provider ที่เพิ่งสร้างหรือเลือกไว้ หากไม่พบให้ตรวจว่าใช้บัญชีผู้ดูแลถูกบัญชี',
                    'จด Provider ID จากหน้า Basic settings ของ Provider',
                    'เลือก Channel ประเภท Messaging API ของ OA หอพักนี้ แล้วเปิด Basic settings',
                    'จด Channel ID และ Channel secret ไว้สำหรับขั้นตอนกรอกข้อมูล ไม่ต้องสร้าง Channel access token',
                ],
                'https://developers.line.biz/console/',
                'เปิด LINE Developers',
            ],
            [
                'สร้าง LINE Login ให้หอพัก',
                [
                    'อยู่ภายใต้ Provider เดียวกับ Messaging API แล้วเลือกสร้าง Channel ประเภท LINE Login',
                    'กรอกข้อมูลหอพัก เลือกประเทศไทยและชนิดแอป Web app ตามแบบฟอร์ม LINE',
                    'เมื่อสร้างเสร็จ เปิด Basic settings แล้วจด LINE Login Channel ID และ Channel secret แยกจากของ Messaging API',
                    'ตั้ง Linked LINE Official Account ให้เป็น OA ของหอพักนี้',
                    'ก่อนเปิดให้ผู้เช่าทั่วไปใช้งาน ให้เปลี่ยนสถานะ LINE Login จาก Developing เป็น Published',
                ],
                'https://developers.line.biz/en/docs/line-login/getting-started/',
                'ดูคู่มือ LINE Login ทางการ',
            ],
        ];
        const prep = guides.map(([title, steps, url, text]) => {
            const section = node('section');
            section.className = 'guide-step';
            node('h4', title, section);
            const list = node('ol', undefined, section);
            for (const text of steps) node('li', text, list);
            const link = node('a', text, section);
            link.href = url;
            link.target = '_blank';
            link.rel = 'noopener';
            dialog.insertBefore(section, step1);
            return section;
        });
        step1.querySelector('h4').textContent = 'เพิ่ม LIFF และตั้งหน้าเว็บ';
        step1.querySelector('p').textContent =
            'ใน LINE Login Channel เลือกแท็บ LIFF → Add ตั้งชื่อแอปของหอพัก ขนาด Full และเปิด scope profile จากนั้นใช้ Endpoint URL ด้านล่าง แล้วคัดลอก LIFF ID ที่ได้รับ';
        step2.querySelector('h4').textContent = 'กรอกข้อมูลและตรวจชื่อ OA';
        step3.querySelector('h4').textContent = 'เชื่อมต่อ Webhook';
        step4.querySelector('h4').textContent = 'ทดสอบบนมือถือและเริ่มใช้งาน';
        const sections = [...prep, step1, step2, step3, step4];
        sections.forEach((section) => section.classList.add('guide-step'));
        const progress = node('nav');
        progress.className = 'guide-progress';
        progress.setAttribute('aria-label', 'ขั้นตอนเชื่อมต่อ LINE');
        dialog.insertBefore(progress, sections[0]);
        const count = node('p');
        count.className = 'guide-count';
        progress.before(count);
        const controls = node('div', undefined, dialog);
        controls.className = 'guide-navigation';
        let index = info.ready ? 6 : info.configured ? 5 : 0;
        const dots = [];
        function go(next) {
            index = Math.max(0, Math.min(6, next));
            sections.forEach((section, i) => (section.hidden = i !== index));
            dots.forEach((dot, i) =>
                i === index ? dot.setAttribute('aria-current', 'step') : dot.removeAttribute('aria-current'),
            );
            count.textContent = 'ขั้นตอน ' + (index + 1) + ' จาก 7';
            back.disabled = index === 0;
            forward.textContent = index === 6 ? 'ตรวจสอบและเสร็จสิ้น' : 'ถัดไป';
            stateBox.hidden = index < 4;
            dialog.scrollTop = 0;
        }
        const back = button('ย้อนกลับ', () => go(index - 1), controls);
        const forward = button(
            'ถัดไป',
            async () => {
                const state = dialog.lineConnectionState || info;
                if (index === 4 && !state.configured) throw Error('กรุณาตรวจและบันทึก OA ก่อน');
                if (index === 5 && !(state.webhook_status?.active && state.webhook_status?.success))
                    throw Error('กรุณาเปิด Use webhook และตรวจให้ผ่านก่อน');
                if (index === 6) {
                    await refresh();
                    if (!dialog.lineConnectionState?.ready)
                        throw Error('กรุณาทดสอบด้วยบัญชี LINE เดียวกันให้ครบก่อน');
                    dialog.close();
                    return;
                }
                go(index + 1);
            },
            controls,
        );
        sections.forEach((section, i) => {
            const dot = button(String(i + 1), () => go(i), progress);
            dot.setAttribute(
                'aria-label',
                'ขั้นตอน ' + (i + 1) + ' ' + section.querySelector('h4').textContent,
            );
            dots.push(dot);
        });
        dialog.lineGuide = { go };
        go(index);
    };
    App.openLineConnection = async function () {
        const dorm = this.currentDorm.dorm_id;
        const dialog = node('dialog');
        dialog.className = 'workflow-dialog line-setup-dialog';
        dialog.id = 'line-setup-dialog';
        node('h3', 'เชื่อมต่อ LINE OA · ' + this.currentDorm.name, dialog);
        const feedback = node('p', '', dialog);
        feedback.setAttribute('role', 'status');
        let draft = null,
            proof = null;
        const close = button('ปิด', () => dialog.close(), dialog);
        close.classList.add('dialog-close');
        dialog.onclose = () => {
            dialog.querySelectorAll('input[type=password]').forEach((el) => (el.value = ''));
            draft = null;
            proof = null;
            dialog.remove();
        };
        document.body.append(dialog);
        dialog.showModal();
        const info = await this.lineRequest(dorm);
        const step1 = node('section', undefined, dialog);
        node('h4', '1. เตรียมบัญชีของเจ้าของหอพัก', step1);
        node(
            'p',
            'ใช้ OA ของหอพักนี้ และเปิด Messaging API ก่อน จากนั้นสร้าง LINE Login ใน Provider เดียวกัน และเพิ่ม LIFF โดยเปิด scope profile',
            step1,
        );
        const docs = node('a', 'เปิด LINE Developers', step1);
        docs.href = 'https://developers.line.biz/console/';
        docs.target = '_blank';
        docs.rel = 'noopener';
        const endpoint = field(step1, 'LIFF Endpoint URL — คัดลอกไปตั้งค่าใน LINE');
        endpoint.readOnly = true;
        endpoint.value = info.endpoint;
        button('คัดลอก Endpoint URL', () => navigator.clipboard.writeText(endpoint.value), step1);
        node(
            'p',
            'ตั้ง Linked LINE Official Account ของ LINE Login ให้เป็น OA นี้ และเปลี่ยนสถานะ LINE Login เป็น Published เมื่อพร้อมให้ผู้เช่าใช้งาน',
            step1,
        );
        const step2 = node('section', undefined, dialog);
        node('h4', '2. ตรวจ OA และ LIFF กับ LINE', step2);
        const form = node('form', undefined, step2);
        form.id = 'line-setup-form';
        const fields = {};
        for (const [key, label, type] of [
            ['provider_id', 'Provider ID', 'text'],
            ['channel_id', 'Messaging API Channel ID', 'text'],
            ['channel_secret', 'Messaging API Channel secret', 'password'],
            ['login_channel_id', 'LINE Login Channel ID', 'text'],
            ['login_channel_secret', 'LINE Login Channel secret — ใช้ตรวจ LIFF ครั้งนี้เท่านั้น', 'password'],
            ['liff_id', 'LIFF ID', 'text'],
        ]) {
            fields[key] = field(form, label, type);
            fields[key].name = key;
            fields[key].required = true;
            fields[key].maxLength = 256;
            if (info.connection?.[key]) fields[key].value = info.connection[key];
        }
        const providerLabel = node('label', undefined, form);
        const provider = node('input', undefined, providerLabel);
        provider.type = 'checkbox';
        provider.required = true;
        provider.name = 'provider_confirmed';
        providerLabel.append(
            document.createTextNode(' ฉันตรวจแล้วว่า Messaging API และ LINE Login อยู่ใน Provider เดียวกัน'),
        );
        const result = node('div', undefined, step2);
        let saveButton;
        form.oninput = () => {
            draft = null;
            proof = null;
            result.replaceChildren();
        };
        const verify = button('ตรวจสอบข้อมูลกับ LINE', () => form.requestSubmit(), form);
        verify.id = 'line-setup-verify';
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (verify.disabled && verify.dataset.busy) return;
            verify.disabled = true;
            verify.dataset.busy = '1';
            feedback.textContent = 'กำลังตรวจข้อมูลกับ LINE…';
            try {
                const data = Object.fromEntries(
                    Object.entries(fields).map(([key, input]) => [key, input.value.trim()]),
                );
                data.provider_confirmed = provider.checked;
                const checked = await this.lineRequest(dorm, '/preview', data);
                if (
                    Object.entries(fields).some(([key, field]) => field.value.trim() !== data[key]) ||
                    provider.checked !== data.provider_confirmed
                )
                    throw Error('ข้อมูลเปลี่ยนระหว่างตรวจ กรุณาตรวจอีกครั้ง');
                draft = data;
                proof = checked.verification_token;
                result.replaceChildren();
                node('strong', 'พบ OA: ' + checked.bot.name + ' (' + checked.bot.basic_id + ')', result);
                node(
                    'p',
                    'ตรวจว่าเป็น OA ของหอพักนี้ก่อนบันทึก ระบบจะออก token ให้เองโดยอัตโนมัติ ไม่ต้องคัดลอก access token',
                    result,
                );
                const label = node('label', undefined, result);
                const confirmed = node('input', undefined, label);
                confirmed.type = 'checkbox';
                label.append(document.createTextNode(' ยืนยันว่า OA นี้เป็นของหอพักที่กำลังตั้งค่า'));
                saveButton = button(
                    'บันทึกการเชื่อมต่อ',
                    async () => {
                        if (!confirmed.checked) throw Error('ยืนยันชื่อ OA ก่อนบันทึก');
                        if (!draft || !proof) throw Error('กรุณาตรวจข้อมูลอีกครั้ง');
                        const saved = await this.lineRequest(
                            dorm,
                            '',
                            { ...draft, verification_token: proof, confirm_bot: true },
                            'PUT',
                        );
                        feedback.textContent = saved.message;
                        fields.login_channel_secret.value = '';
                        fields.channel_secret.value = '';
                        draft = null;
                        proof = null;
                        result.replaceChildren();
                        await refresh();
                    },
                    result,
                );
                saveButton.id = 'line-setup-save';
                feedback.textContent = 'ตรวจข้อมูลผ่านแล้ว ยังไม่ได้เปลี่ยน Webhook จนกว่าจะกดในขั้นตอนถัดไป';
            } catch (error) {
                feedback.textContent = error.message;
            } finally {
                verify.disabled = false;
                delete verify.dataset.busy;
            }
        };
        const step3 = node('section', undefined, dialog);
        node('h4', '3. ตั้ง Webhook และเปิดรับข้อความ', step3);
        const webhook = field(step3, 'Webhook ของหอพักนี้');
        webhook.readOnly = true;
        webhook.value = info.webhook;
        button('คัดลอก Webhook', () => navigator.clipboard.writeText(webhook.value), step3);
        button(
            'ตั้ง Webhook ให้ OA นี้',
            async () => {
                try {
                    const response = await this.lineRequest(dorm, '/webhook', {});
                    feedback.textContent = response.message;
                } catch (error) {
                    if (!error.data?.requires_confirmation) throw error;
                    const warning = node('div', undefined, step3);
                    node('p', 'OA นี้ใช้งาน Webhook เดิม: ' + error.data.existing_endpoint, warning);
                    node(
                        'p',
                        'หากเปลี่ยน ระบบเดิมที่รับข้อความจาก OA นี้อาจไม่ได้รับข้อความต่อ ตรวจให้แน่ใจก่อน',
                        warning,
                    );
                    button(
                        'ยืนยันเปลี่ยนเป็น Webhook ของหอพักนี้',
                        async () => {
                            const response = await this.lineRequest(dorm, '/webhook', {
                                replace_existing: true,
                            });
                            feedback.textContent = response.message;
                            warning.remove();
                            await refresh();
                        },
                        warning,
                    );
                }
                await refresh();
            },
            step3,
        );
        node('p', 'เปิด Use webhook ใน LINE Developers ด้วยตนเอง แล้วกดตรวจสอบด้านล่าง', step3);
        button(
            'ตรวจ Webhook และ Use webhook',
            async () => {
                const response = await this.lineRequest(dorm, '/webhook-check', {});
                feedback.textContent = response.message;
                await refresh();
            },
            step3,
        );
        const step4 = node('section', undefined, dialog);
        node('h4', '4. ทดสอบ OA กับ LIFF ด้วยมือถือ', step4);
        node(
            'p',
            'ใช้ LINE ส่วนตัวบัญชีเดียวกัน เพิ่มเพื่อน OA นี้ ส่งรหัสทดสอบในแชต แล้วเปิดลิงก์ LIFF ระบบจะตรวจว่าบัญชีผู้ใช้ตรงกันจริง',
            step4,
        );
        const pairing = node('div', undefined, step4);
        button(
            'สร้างรหัสทดสอบ (ใช้ได้ 10 นาที)',
            async () => {
                const test = await this.lineRequest(dorm, '/challenge', {});
                pairing.replaceChildren();
                node('p', 'ส่งข้อความนี้ไปที่ OA ' + test.basic_id, pairing);
                const code = field(pairing, 'ข้อความทดสอบ');
                code.readOnly = true;
                code.value = test.message;
                button('คัดลอกข้อความ', () => navigator.clipboard.writeText(test.message), pairing);
                const link = node('a', 'เปิด LIFF ทดสอบด้วย LINE บัญชีเดียวกัน', pairing);
                link.href = test.url;
                link.target = '_blank';
                link.rel = 'noopener';
                link.className = 'btn btn-primary';
                const qr = node('div', undefined, pairing);
                if (typeof QRCode !== 'undefined')
                    new QRCode(qr, { text: test.url, width: 160, height: 160 });
            },
            step4,
        );
        const stateBox = node('p', undefined, dialog);
        stateBox.id = 'line-setup-status';
        stateBox.setAttribute('role', 'status');
        async function refresh() {
            const state = await App.lineRequest(dorm);
            dialog.lineConnectionState = state;
            const checks = [
                [state.configured, 'บันทึก OA แล้ว', 'ยังไม่บันทึก OA'],
                [state.webhook_status?.active && state.webhook_status?.success, 'Webhook พร้อม', 'ตรวจ Webhook / เปิด Use webhook'],
                [state.paired, 'บัญชี LIFF ตรงกับ OA', 'รอทดสอบบัญชีบนมือถือ'],
            ];
            stateBox.replaceChildren();
            for (const [passed, done, pending] of checks) {
                const item = node('span', undefined, stateBox);
                item.className = 'line-check';
                const icon = node('span', passed ? '✓' : '', item);
                icon.className = passed ? 'line-check-icon is-passed' : 'line-check-icon';
                icon.setAttribute('aria-hidden', 'true');
                node('span', passed ? done : pending, item);
            }
            if (state.ready) {
                const ready = node('strong', 'พร้อมใช้งานแล้ว', stateBox);
                ready.className = 'line-check-ready';
                await App.loadLineConnectionStatus();
            }
        }
        const resultButton = button('ตรวจสอบผลการเชื่อมต่อ', refresh, step4);
        await refresh();
        this.enhanceLineGuide(dialog, { step1, step2, step3, step4, info, stateBox, refresh });
    };
})();
