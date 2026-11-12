/* Invoice review requests and tenant confirmation of completed repairs. */
(() => {
    const node = (tag, text, parent) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        parent?.append(element);
        return element;
    };
    const dialog = (title) => {
        const box = node('dialog');
        box.className = 'tenant-dialog';
        node('h3', title, box);
        const close = node('button', 'ปิด', box);
        close.className = 'btn btn-outline';
        close.onclick = () => box.close();
        box.addEventListener('close', () => box.remove());
        document.body.append(box);
        box.showModal();
        return box;
    };
    const request = async (url, body) => {
        const response = await LiffApp.request(url, { method: 'POST', body: JSON.stringify(body) });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'บันทึกไม่สำเร็จ');
        return data;
    };
    const renderPayments = LiffApp.renderPaymentHistory;
    LiffApp.renderPaymentHistory = function (bills) {
        renderPayments.call(this, bills);
        const container = document.getElementById('payment-history-container');
        for (const bill of bills) {
            if (bill.payment_status === 'paid') continue;
            const row = node('div', undefined, container);
            if (bill.dispute_reason) node('p', 'แจ้งให้ตรวจสอบแล้ว · ' + bill.dispute_reason, row);
            const button = node('button', 'แจ้งบิลไม่ถูกต้อง รอบ ' + bill.billing_month.slice(0, 7), row);
            button.className = 'btn btn-outline';
            button.onclick = () => {
                const box = dialog('แจ้งใบแจ้งหนี้ไม่ถูกต้อง');
                const form = node('form', undefined, box);
                const label = node('label', 'เหตุผลที่ขอให้ตรวจสอบ', form);
                const reason = node('textarea', undefined, label);
                reason.className = 'form-control';
                reason.required = true;
                reason.maxLength = 2000;
                reason.rows = 4;
                const send = node('button', 'ส่งให้เจ้าหน้าที่ตรวจสอบ', form);
                send.className = 'btn btn-primary';
                form.onsubmit = async (event) => {
                    event.preventDefault();
                    if (send.disabled || !reason.value.trim()) return;
                    send.disabled = true;
                    try {
                        const result = await request('/api/liff/invoices/' + bill.bill_id + '/dispute', {
                            reason: reason.value,
                        });
                        box.close();
                        DormUI.notice(result.message);
                        await this.checkStatus();
                    } catch (error) {
                        DormUI.notice(error.message);
                    } finally {
                        send.disabled = false;
                    }
                };
            };
        }
    };
    const renderRepairs = LiffApp.renderRepairHistory;
    LiffApp.renderRepairHistory = function (issues) {
        renderRepairs.call(this, issues);
        const container = document.getElementById('repairs-history-container');
        for (const issue of issues) {
            if (!issue.completion_requested || issue.status !== 'in_progress') continue;
            const button = node('button', 'ถ่ายรูปหลังซ่อมและยืนยันงาน #' + issue.issue_id, container);
            button.className = 'btn btn-primary';
            button.onclick = () => {
                const box = dialog('ยืนยันซ่อมเสร็จ');
                node('p', issue.equipment_name_snapshot || issue.description, box);
                const form = node('form', undefined, box);
                const label = node('label', 'ถ่ายหรือแนบรูปอุปกรณ์หลังซ่อม', form);
                const file = node('input', undefined, label);
                file.type = 'file';
                file.accept = 'image/jpeg,image/png';
                file.setAttribute('capture', 'environment');
                file.required = true;
                file.className = 'form-control';
                const preview = node('img', undefined, form);
                preview.alt = 'รูปหลังซ่อม';
                preview.style.cssText = 'display:none;max-width:100%;max-height:260px';
                let photo = null;
                let photoVersion = 0;
                const send = node('button', 'ยืนยันซ่อมเสร็จพร้อมรูป', form);
                send.className = 'btn btn-primary';
                send.disabled = true;
                file.onchange = () => {
                    const version = ++photoVersion;
                    photo = null;
                    send.disabled = true;
                    preview.style.display = 'none';
                    const selected = file.files[0];
                    if (!selected) return;
                    if (
                        !['image/jpeg', 'image/png'].includes(selected.type) ||
                        selected.size > 8 * 1024 * 1024
                    ) {
                        DormUI.notice('ใช้รูป JPG หรือ PNG ขนาดไม่เกิน 8 MB');
                        file.value = '';
                        return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => {
                        if (version !== photoVersion) return;
                        photo = reader.result;
                        preview.src = photo;
                        preview.style.display = 'block';
                        send.disabled = false;
                    };
                    reader.onerror = () => {
                        if (version === photoVersion) DormUI.notice('อ่านรูปไม่สำเร็จ กรุณาเลือกใหม่');
                    };
                    reader.readAsDataURL(selected);
                };
                form.onsubmit = async (event) => {
                    event.preventDefault();
                    if (!photo || send.disabled) return;
                    send.disabled = true;
                    file.disabled = true;
                    try {
                        const result = await request('/api/liff/issues/' + issue.issue_id + '/complete', {
                            after_image_base64: photo,
                        });
                        box.close();
                        DormUI.notice(result.message);
                        await this.checkStatus();
                    } catch (error) {
                        DormUI.notice(error.message);
                    } finally {
                        send.disabled = false;
                        file.disabled = false;
                    }
                };
            };
        }
    };
    const check = LiffApp.checkStatus;
    LiffApp.showMenuLink = function (proof) {
        document.getElementById('section-unregistered').style.display = 'none';
        document.getElementById('section-registered').style.display = 'none';
        document.getElementById('liff-bottom-nav').style.display = 'none';
        const box = dialog('ผูกเมนูเจ้าของหรือเจ้าหน้าที่');
        node(
            'p',
            'ยืนยันใช้ LINE บัญชีที่เปิดอยู่นี้กับบัญชีจัดการหอพักที่สร้างลิงก์ จากนั้นกลับไปเปิดแชต OA เพื่อดูเมนูตามสิทธิ์',
            box,
        );
        const send = node('button', 'ยืนยันผูกเมนูของฉัน', box);
        send.className = 'btn btn-primary';
        send.onclick = async () => {
            if (send.disabled) return;
            send.disabled = true;
            try {
                const result = await request('/api/liff/menu-link', { proof });
                history.replaceState(
                    null,
                    '',
                    location.pathname + '?dorm_id=' + encodeURIComponent(LiffApp.dormId),
                );
                box.close();
                DormUI.notice(result.message);
            } catch (error) {
                DormUI.notice(error.message);
                send.disabled = false;
            }
        };
    };
    LiffApp.checkStatus = async function (...args) {
        const result = await check.apply(this, args);
        if (this.requestedTab && this.portalData?.tenant) {
            if (['profile', 'payment', 'repairs', 'meter', 'dashboard'].includes(this.requestedTab))
                this.switchTab(this.requestedTab);
            this.requestedTab = null;
        }
        return result;
    };
})();
