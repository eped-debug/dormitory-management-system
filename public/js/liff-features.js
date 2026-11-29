/* Tenant presentation and camera lifecycle. Authentication remains in LiffApp.request. */
(() => {
    const $ = (id) => document.getElementById(id);
    const node = (tag, text, parent) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (parent) parent.append(el);
        return el;
    };
    const button = (text, action, parent) => {
        const el = node('button', text, parent);
        el.type = 'button';
        el.className = 'btn btn-outline';
        el.onclick = () =>
            Promise.resolve()
                .then(action)
                .catch((e) => DormUI.notice(e.message));
        return el;
    };
    const modal = (title) => {
        const box = node('dialog');
        box.className = 'tenant-dialog';
        const header = node('div', undefined, box);
        header.className = 'dialog-heading';
        node('h3', title, header);
        button('ปิด', () => box.close(), header);
        box.addEventListener('close', () => box.remove());
        document.body.append(box);
        box.showModal();
        return box;
    };
    LiffApp.runConnectionTest = async function (code) {
        $('section-unregistered').style.display = 'none';
        $('section-registered').style.display = 'none';
        $('liff-bottom-nav').style.display = 'none';
        const card = node('section');
        card.className = 'liff-card';
        document.querySelector('.liff-container').prepend(card);
        node('h3', 'ทดสอบการเชื่อมต่อหอพัก', card);
        const info = node('p', 'กำลังตรวจบัญชี LINE…', card);
        node('p', 'ใช้ LINE บัญชีนี้ส่งข้อความต่อไปนี้ไปที่ OA ของหอพัก', card);
        const value = node('p', 'CONNECT ' + code, card);
        value.style.overflowWrap = 'anywhere';
        button('คัดลอกข้อความทดสอบ', () => navigator.clipboard.writeText('CONNECT ' + code), card);
        const verify = async () => {
            const response = await this.request('/api/liff/connection-proof', {
                method: 'POST',
                body: JSON.stringify({ code }),
            });
            const data = await response.json();
            if (!response.ok) throw Error(data.error);
            info.textContent = data.message;
            if (data.paired) sessionStorage.removeItem('line_setup_test_' + this.dormId);
        };
        button('ส่งข้อความแล้ว ตรวจอีกครั้ง', verify, card);
        button(
            'กลับหน้าหอพัก',
            () => {
                sessionStorage.removeItem('line_setup_test_' + this.dormId);
                location.replace('/liff-app.html?dorm_id=' + encodeURIComponent(this.dormId));
            },
            card,
        );
        try {
            await verify();
        } catch (error) {
            info.textContent = error.message;
        }
    };
    const status = {
        approved: 'ผ่านการตรวจสอบ',
        needs_correction: 'กรุณาแก้ไข',
        pending: 'รอตรวจสอบ',
        rejected: 'ไม่ผ่าน',
        active: 'เข้าพักแล้ว',
        expired: 'หมดอายุ',
        cancelled: 'ยกเลิกแล้ว',
        confirmed: 'ยืนยันนัดแล้ว',
        in_progress: 'กำลังดำเนินการ',
        done: 'เสร็จสิ้น',
        paid: 'ชำระแล้ว',
        unpaid: 'รอชำระ',
        pending_verify: 'รอตรวจสลิป',
        pending_review: 'รอตรวจมิเตอร์',
        verified: 'ยืนยันแล้ว',
        superseded: 'เปลี่ยนนัดแล้ว',
        completed: 'เสร็จสิ้น',
    };
    LiffApp.statusLabel = (value) => status[value] || value || '—';
    LiffApp.categoryLabel = (value) =>
        ({
            electrical: 'ไฟฟ้า',
            electric: 'ไฟฟ้า',
            plumbing: 'ประปา',
            water: 'ประปา',
            furniture: 'เฟอร์นิเจอร์',
            equipment: 'อุปกรณ์ภายในห้อง',
            air_conditioner: 'เครื่องปรับอากาศ',
            aircon: 'เครื่องปรับอากาศ',
            structure: 'โครงสร้าง',
            other: 'อื่น ๆ',
            internet: 'อินเทอร์เน็ต',
        })[value] || value;
    const dateTime = (value) =>
        value
            ? new Date(value).toLocaleString('th-TH', {
                  timeZone: 'Asia/Bangkok',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  hour12: false,
              })
            : 'ยังไม่นัดหมาย';
    // Move the existing history card into Payments; keep one DOM instance and one navigation destination.
    const oldHistory = $('tab-content-history');
    $('tab-content-payment').append(...oldHistory.children);
    oldHistory.remove();
    const cycleBar = node('label', 'รอบเดือนสำหรับทดสอบ');
    cycleBar.className = 'tenant-cycle';
    const cycle = node('input', undefined, cycleBar);
    cycle.type = 'month';
    cycle.id = 'tenant-cycle-input';
    cycle.value = DormDates.month();
    cycle.setAttribute('aria-label', 'รอบเดือนสำหรับทดสอบ');
    document.querySelector('.liff-header').after(cycleBar);
    LiffApp.selectedMonth = cycle.value;
    cycle.onchange = async () => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cycle.value)) return;
        LiffApp.selectedMonth = cycle.value;
        LiffApp.paymentBillId = null;
        LiffApp.resetSlipDraft();
        LiffApp.currentWaterPhotoBase64 = null;
        $('tenant-water-reading').value = '';
        await LiffApp.checkStatus();
    };
    const announcementBox = node('section');
    announcementBox.id = 'price-announcements';
    announcementBox.setAttribute('aria-label', 'ประกาศปรับราคา');
    cycleBar.after(announcementBox);
    LiffApp.renderAnnouncements = function (items) {
        announcementBox.replaceChildren();
        announcementBox.hidden = !items.length;
        for (const item of items) {
            const card = node('article', undefined, announcementBox);
            card.className = 'price-announcement';
            node('strong', 'ประกาศปรับราคา · ' + item.title, card);
            node('p', item.message, card);
            node('small', 'มีผลวันที่ ' + DormDates.label(item.effective_from), card);
        }
    };
    LiffApp.renderUsageChart = function (readings) {
        const grouped = new Map();
        const limit = this.selectedMonth || DormDates.month();
        for (const reading of readings) {
            const month = DormDates.month(reading.billing_month);
            if (reading.status !== 'confirmed' || month > limit) continue;
            if (!grouped.has(month)) grouped.set(month, { water: 0, electric: 0 });
            grouped.get(month)[reading.utility_type] += Number(reading.consumption_units || 0);
        }
        const months = [...grouped.keys()].sort().slice(-12);
        this.usageChart?.destroy();
        this.usageChart = null;
        let hint = $('usage-chart-hint');
        if (!hint) {
            hint = node('p');
            hint.id = 'usage-chart-hint';
            $('tenant-utility-chart').parentElement.after(hint);
        }
        hint.textContent = months.length
            ? 'หน่วยที่ใช้จากมิเตอร์ที่เจ้าของยืนยันแล้ว'
            : 'ยังไม่มีข้อมูลมิเตอร์ที่ยืนยันสำหรับแสดงกราฟ';
        if (typeof Chart !== 'undefined')
            this.usageChart = new Chart($('tenant-utility-chart'), {
                type: 'bar',
                data: {
                    labels: months,
                    datasets: [
                        {
                            label: 'น้ำประปา (หน่วย)',
                            data: months.map((m) => grouped.get(m).water),
                            backgroundColor: '#38a5c7',
                        },
                        {
                            label: 'ไฟฟ้า (หน่วย)',
                            data: months.map((m) => grouped.get(m).electric),
                            backgroundColor: '#ac8739',
                        },
                    ],
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true } },
                },
            });
    };
    LiffApp.renderDocuments = function (documents) {
        const box = $('prof-docs-container');
        box.replaceChildren();
        const latest = new Map();
        for (const document of documents) {
            const key = document.requirement_id;
            const prev = latest.get(key);
            if (!prev || Number(document.document_id) > Number(prev.document_id)) latest.set(key, document);
        }
        const render = (document, parent) => {
            const row = node('div', undefined, parent);
            row.className = 'document-row';
            const link = node('a', document.document_name, row);
            link.href = document.storage_key;
            link.onclick = (event) => {
                event.preventDefault();
                this.openDocument(document);
            };
            node('p', this.statusLabel(document.review_status), row).className = 'status-text';
            if (document.review_note)
                node('p', 'ข้อความจากเจ้าของ: ' + document.review_note, row).className = 'review-note';
        };
        for (const document of latest.values()) render(document, box);
        const previous = documents.filter((d) => latest.get(d.requirement_id) !== d);
        if (previous.length) {
            const history = node('details', undefined, box);
            node('summary', 'ดูประวัติเอกสารก่อนหน้า (' + previous.length + ')', history);
            previous.forEach((d) => render(d, history));
        }
        if (!documents.length) node('p', 'ยังไม่มีเอกสารแนบ', box);
    };
    LiffApp.openDocument = function (document) {
        const box = modal(document.document_name);
        if (/\.pdf(?:$|\?)/i.test(document.storage_key)) {
            const frame = node('iframe', undefined, box);
            frame.src = document.storage_key;
            frame.title = document.document_name;
            frame.className = 'document-frame';
        } else {
            const image = node('img', undefined, box);
            image.src = document.storage_key;
            image.alt = document.document_name;
            image.className = 'modal-image';
        }
    };

    LiffApp.resetSlipDraft = function () {
        this.currentSlipBase64 = null;
        $('slip-file-input').value = '';
        $('slip-preview-img').removeAttribute('src');
        $('slip-preview-img').style.display = 'none';
    };
    LiffApp.renderSlipUpload = function (data) {
        const card = $('card-slip-upload');
        let state = $('payment-upload-state');
        if (!state) {
            state = node('p');
            state.id = 'payment-upload-state';
            state.setAttribute('role', 'status');
            card.querySelector('form').before(state);
        }
        let picker = $('slip-bill-select');
        if (!picker) {
            const group = node('div');
            group.className = 'form-group';
            const label = node('label', 'เลือกใบแจ้งหนี้ที่จะแนบหลักฐาน', group);
            label.htmlFor = 'slip-bill-select';
            label.className = 'form-label';
            picker = node('select', undefined, group);
            picker.id = 'slip-bill-select';
            picker.className = 'form-control';
            picker.required = true;
            card.querySelector('form').prepend(group);
            picker.onchange = () => {
                this.resetSlipDraft();
                this.paymentBill =
                    this.uploadableBills.find((b) => String(b.bill_id) === picker.value) || null;
                this.paymentBillId = this.paymentBill?.bill_id;
            };
        }
        const bills = [
            ...new Map(
                [...(data.payment_history || []), ...(data.current_bill ? [data.current_bill] : [])]
                    .filter((b) => b.payment_status === 'unpaid')
                    .map((b) => [String(b.bill_id), b]),
            ).values(),
        ];
        this.uploadableBills = bills;
        const previous = this.paymentBill?.bill_id;
        this.paymentBill =
            bills.find((b) => String(b.bill_id) === String(this.paymentBillId)) ||
            bills.find((b) => b.bill_id === data.current_bill?.bill_id) ||
            bills[0] ||
            null;
        this.paymentBillId = this.paymentBill?.bill_id;
        if (previous && previous !== this.paymentBill?.bill_id) this.resetSlipDraft();
        picker.replaceChildren();
        for (const bill of bills) {
            const option = node(
                'option',
                'รอบเดือน ' +
                    DormDates.month(bill.billing_month) +
                    ' · ' +
                    Number(bill.total_amount ?? bill.base_amount).toLocaleString('th-TH', {
                        minimumFractionDigits: 2,
                    }) +
                    ' บาท' +
                    (bill.room_number ? ' · ห้อง ' + bill.room_number : ''),
                picker,
            );
            option.value = bill.bill_id;
        }
        picker.value = String(this.paymentBillId || '');
        card.hidden = false;
        card.style.display = 'block';
        for (const field of card.querySelectorAll('input,select,textarea,button'))
            field.disabled = !bills.length;
        if (!bills.length) {
            const option = node('option', 'ไม่มีใบแจ้งหนี้ที่รอแนบหลักฐาน', picker);
            option.value = '';
        }
        state.textContent = bills.length
            ? 'แนบรูปสลิปและระบุวันเวลาที่โอนสำหรับใบแจ้งหนี้ที่เลือกได้ด้านล่าง'
            : (data.payment_history || []).some((b) => b.payment_status === 'pending_verify')
              ? 'ส่งหลักฐานการโอนเงินแล้ว กำลังรอเจ้าของตรวจสอบ ดูสถานะได้ในประวัติใบแจ้งหนี้'
              : (data.payment_history || []).length
                ? 'ไม่มีใบแจ้งหนี้ที่รอแนบหลักฐานการโอนเงิน ดูรายการที่ชำระแล้วได้ในประวัติใบแจ้งหนี้'
                : 'ยังไม่มีใบแจ้งหนี้ เมื่อเจ้าของออกบิลแล้วจะแนบหลักฐานการโอนเงินได้ที่นี่';
    };
    LiffApp.renderPaymentHistory = function (bills) {
        const box = $('payment-history-container');
        box.replaceChildren();
        if (!bills.length) node('p', 'ยังไม่มีประวัติการชำระเงิน', box);
        for (const bill of bills) {
            const row = button('', () => this.openInvoiceJPEG(bill), box);
            row.className = 'history-row';
            node('strong', 'รอบเดือน ' + bill.billing_month.slice(0, 7), row);
            node('span', this.statusLabel(bill.payment_status), row).className =
                'status-pill ' + bill.payment_status;
            node('span', 'ดูใบแจ้งหนี้ ›', row).className = 'row-hint';
        }
    };
    LiffApp.openInvoiceJPEG = async function (bill) {
        const box = modal('ใบแจ้งหนี้ ' + bill.billing_month.slice(0, 7));
        const progress = node('p', 'กำลังเตรียมใบแจ้งหนี้ JPEG…', box);
        try {
            let url = bill.invoice_image_url;
            if (!url) {
                if (typeof html2canvas === 'undefined') await InvoiceGenerator.loadHtml2Canvas();
                const paper = node('div');
                paper.className = 'invoice-render-source';
                paper.innerHTML = InvoiceGenerator.buildInvoiceHTML(bill);
                document.body.append(paper);
                try {
                    await document.fonts.ready;
                    InvoiceGenerator.renderQRCode('invoice-qr-canvas-holder', bill.promptpay_payload);
                    const canvas = await html2canvas(paper.firstElementChild, {
                        scale: 1.6,
                        backgroundColor: '#fff',
                        logging: false,
                        useCORS: true,
                    });
                    url = canvas.toDataURL('image/jpeg', 0.93);
                } finally {
                    paper.remove();
                }
            }
            progress.remove();
            const image = node('img', undefined, box);
            image.src = url;
            image.alt = 'ใบแจ้งหนี้รอบเดือน ' + bill.billing_month.slice(0, 7);
            image.className = 'modal-image';
            const download = node('a', 'บันทึกใบแจ้งหนี้ JPEG', box);
            download.href = url;
            download.download = 'invoice-' + bill.billing_month.slice(0, 7) + '.jpeg';
            download.className = 'btn btn-primary';
            if (bill.payment_proof_url)
                button(
                    'ดูสลิปที่แนบ',
                    () => {
                        const proof = modal('สลิปการชำระเงิน');
                        const img = node('img', undefined, proof);
                        img.src = bill.payment_proof_url;
                        img.alt = 'สลิปชำระเงิน';
                        img.className = 'modal-image';
                    },
                    box,
                );
        } catch (error) {
            progress.textContent = 'สร้างภาพไม่สำเร็จ: ' + error.message;
        }
    };
    LiffApp.renderRepairHistory = function (issues) {
        const box = $('repairs-history-container');
        box.replaceChildren();
        if (!issues.length) node('p', 'ยังไม่มีรายการแจ้งซ่อม', box);
        for (const issue of issues) {
            const row = button('', () => this.openRepairDetails(issue), box);
            row.className = 'history-row repair-row repair-history-card';
            node(
                'strong',
                issue.equipment_name_snapshot
                    ? issue.equipment_category_snapshot + ' / ' + issue.equipment_name_snapshot
                    : this.categoryLabel(issue.category),
                row,
            );
            node('small', 'นัดหมาย · ' + dateTime(issue.scheduled_at), row);
            node('span', this.statusLabel(issue.status), row).className = 'status-pill';
        }
    };
    LiffApp.openRepairPhoto = function (source, title) {
        const box = modal(title);
        box.classList.add('repair-image-dialog');
        const photo = node('img', undefined, box);
        photo.src = source;
        photo.alt = title;
        photo.className = 'repair-full-image';
    };
    LiffApp.openRepairDetails = function (issue) {
        const box = modal('รายการแจ้งซ่อม #' + issue.issue_id);
        box.classList.add('repair-detail-dialog');
        const hero = node('section', undefined, box);
        hero.className = 'repair-detail-hero';
        const symbol = node('span', 'construction', hero);
        symbol.className = 'material-symbols-outlined repair-detail-icon';
        const heading = node('div', undefined, hero);
        node('small', 'อุปกรณ์ที่แจ้งซ่อม', heading);
        node('h4', issue.equipment_name_snapshot || 'ไม่ระบุอุปกรณ์ในรายการเดิม', heading);
        node('span', this.statusLabel(issue.status), hero).className = 'status-pill status-' + issue.status;
        const facts = node('dl', undefined, box);
        facts.className = 'repair-detail-facts';
        for (const [title, value] of [
            ['หมวดหมู่', issue.equipment_category_snapshot || 'ไม่ระบุหมวดในรายการเดิม'],
            [
                'ความเร่งด่วน',
                { normal: 'ปกติ', medium: 'ปานกลาง', urgent: 'เร่งด่วน' }[issue.priority] || 'ปกติ',
            ],
            ['วันที่แจ้ง', issue.reported_at ? dateTime(issue.reported_at) : 'ไม่ระบุในรายการเดิม'],
        ]) {
            const item = node('div', undefined, facts);
            node('dt', title, item);
            node('dd', value, item);
        }
        const description = node('section', undefined, box);
        description.className = 'repair-detail-section';
        node('h4', 'รายละเอียดปัญหา', description);
        node('p', issue.description || 'ไม่ระบุรายละเอียดในรายการเดิม', description);
        const appointment = node('section', undefined, box);
        appointment.className = 'repair-appointment-card';
        const calendarIcon = node('span', 'event_available', appointment);
        calendarIcon.className = 'material-symbols-outlined';
        const appointmentInfo = node('div', undefined, appointment);
        node('h4', 'นัดหมายเข้าซ่อม', appointmentInfo);
        node('strong', dateTime(issue.scheduled_at), appointmentInfo);
        if (issue.appointment_status)
            node('p', 'การตอบรับ · ' + this.statusLabel(issue.appointment_status), appointmentInfo);
        if (issue.appointment_note) node('p', issue.appointment_note, appointmentInfo);
        const photos = node('section', undefined, box);
        photos.className = 'repair-photo-grid';
        for (const [title, source, hint] of [
            ['ก่อนซ่อม', issue.image_url, 'รายการเดิมไม่มีภาพก่อนซ่อม'],
            [
                'หลังซ่อม',
                issue.after_image_url,
                issue.status === 'done' ? 'รายการเดิมไม่มีภาพหลังซ่อม' : 'แนบเมื่อยืนยันซ่อมเสร็จ',
            ],
        ]) {
            const figure = node('figure', undefined, photos);
            node('figcaption', 'ภาพ' + title, figure);
            if (source) {
                const preview = button('', () => this.openRepairPhoto(source, 'ภาพ' + title), figure);
                preview.className = 'repair-photo-button';
                preview.setAttribute('aria-label', 'ดูภาพ' + title + 'ขนาดเต็ม');
                const photo = node('img', undefined, preview);
                photo.src = source;
                photo.alt = 'ภาพ' + title;
                photo.loading = 'lazy';
                node('span', 'แตะเพื่อขยาย', preview);
            } else {
                const empty = node('div', undefined, figure);
                empty.className = 'repair-photo-missing';
                node('span', 'add_photo_alternate', empty).className = 'material-symbols-outlined';
                node('p', hint, empty);
            }
        }
        const request = issue.cancellation_request;
        if (request)
            node(
                'p',
                ({
                    'issue.cancel_requested': 'คำขอยกเลิก รอพิจารณา',
                    'issue.cancel_approved': 'อนุมัติยกเลิกแล้ว',
                    'issue.cancel_rejected': 'ไม่อนุมัติยกเลิก',
                }[request.action] || '') +
                    ' · ' +
                    request.reason,
                box,
            );
        if (
            ['pending', 'confirmed'].includes(issue.appointment_status) &&
            !['cancelled', 'done'].includes(issue.status)
        ) {
            if (issue.appointment_status === 'pending')
                button(
                    'ยืนยันนัดหมาย',
                    async () => {
                        await this.respondAppointment(issue, 'confirm');
                        box.close();
                    },
                    box,
                );
            button(
                'ขอเลื่อนนัด',
                () => {
                    box.close();
                    this.openRepairReason(issue, 'reschedule');
                },
                box,
            );
            button(
                'ขอยกเลิกนัด',
                () => {
                    box.close();
                    this.openRepairReason(issue, 'appointment-cancel');
                },
                box,
            );
        }
        if (['pending', 'in_progress'].includes(issue.status) && request?.action !== 'issue.cancel_requested')
            button(
                'ขอยกเลิกการแจ้งซ่อม',
                () => {
                    box.close();
                    this.openRepairReason(issue, 'cancel');
                },
                box,
            );
        return box;
    };
    LiffApp.openRepairReason = function (issue, action) {
        const title =
            action === 'reschedule'
                ? 'ขอเลื่อนนัดซ่อม'
                : action === 'appointment-cancel'
                  ? 'ขอยกเลิกนัดซ่อม'
                  : 'ขอยกเลิกการแจ้งซ่อม';
        const box = modal(title);
        const form = node('form', undefined, box);
        const label = node('label', 'เหตุผล (จำเป็น)', form);
        const reason = node('textarea', undefined, label);
        reason.className = 'form-control';
        reason.rows = 5;
        reason.required = true;
        reason.maxLength = 2000;
        reason.placeholder =
            action === 'reschedule'
                ? 'ระบุเหตุผลและวันเวลาที่สะดวก'
                : action === 'appointment-cancel'
                  ? 'ระบุเหตุผลที่ไม่สะดวกตามนัด'
                  : 'ระบุเหตุผลที่ต้องการยกเลิก';
        const submit = button('ส่งคำขอ', () => form.requestSubmit(), form);
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (!reason.value.trim()) {
                reason.setCustomValidity('กรุณาระบุเหตุผล');
                reason.reportValidity();
                return;
            }
            submit.disabled = true;
            try {
                const url =
                    '/api/liff/issues/' +
                    issue.issue_id +
                    (action === 'cancel' ? '/cancel-request' : '/appointment-response');
                const response = await this.request(url, {
                    method: 'POST',
                    body: JSON.stringify({
                        reason: reason.value.trim(),
                        action: action === 'reschedule' ? 'reschedule' : 'cancel',
                        appointment_id: issue.appointment_id,
                    }),
                });
                const data = await response.json();
                if (!response.ok) throw Error(data.error);
                box.close();
                await this.checkStatus();
                DormUI.notice(data.message);
            } catch (error) {
                DormUI.notice(error.message);
                submit.disabled = false;
            }
        };
        reason.oninput = () => reason.setCustomValidity('');
    };
    LiffApp.configureMeterPermissions = function (tenant) {
        const select = $('tenant-meter-utility'),
            previous = this.selectedMeterUtility || select.value;
        const permitted = ['water', 'electric'].filter(
            (t) => tenant[t + '_can_record'] && (t !== 'water' || tenant.water_billing_type !== 'flat'),
        );
        select.replaceChildren();
        for (const type of permitted) {
            const option = node('option', type === 'water' ? 'น้ำประปา' : 'ไฟฟ้า', select);
            option.value = type;
        }
        if (permitted.includes(previous)) select.value = previous;
        this.selectedMeterUtility = select.value;
        const form = select.closest('form');
        let message = $('meter-permission-note');
        if (!message) {
            message = node('p');
            message.id = 'meter-permission-note';
            form.before(message);
        }
        let statusBox = $('meter-submission-state');
        if (!statusBox) {
            statusBox = node('div');
            statusBox.id = 'meter-submission-state';
            statusBox.setAttribute('role', 'status');
            form.after(statusBox);
        }
        const update = () => {
            this.selectedMeterUtility = select.value;
            this.currentWaterPhotoBase64 = null;
            $('water-preview-img').style.display = 'none';
            $('camera-result').textContent = '';
            const month = this.selectedMonth || DormDates.month();
            const reading = (this.portalData.meter_history || []).find(
                (r) =>
                    (!tenant.room_id || Number(r.room_id) === Number(tenant.room_id)) &&
                    DormDates.month(r.billing_month) === month &&
                    r.utility_type === select.value,
            );
            const locked = reading && ['pending_review', 'confirmed'].includes(reading.status);
            // Keep utility choice available so the second permitted meter can still be submitted.
            for (const child of [...form.children])
                if (child !== select.closest('.form-group')) child.hidden = !!locked;
            $('tenant-water-reading').closest('.form-group').hidden = false;
            $('tenant-water-reading').hidden = !!locked;
            $('tenant-water-reading').disabled = !!locked;
            form.querySelector('button[type=submit]').disabled = !!locked;
            $('tenant-meter-camera').disabled = !!locked;
            const numberLabel = [...$('tenant-water-reading').parentElement.querySelectorAll('label')].find(
                (label) => !label.hasAttribute('for'),
            );
            if (numberLabel) numberLabel.hidden = !!locked;
            select.disabled = !permitted.length;
            form.hidden = !permitted.length;
            message.textContent = !permitted.length
                ? 'หอพักยังไม่ได้เปิดสิทธิ์จดมิเตอร์สำหรับห้องนี้'
                : locked
                  ? 'รอบเดือน ' + month
                  : 'ถ่ายภาพมิเตอร์จริงแล้วกรอกตัวเลขให้ตรงกับภาพ';
            statusBox.replaceChildren();
            statusBox.hidden = !reading;
            if (reading) {
                node(
                    'strong',
                    reading.status === 'confirmed'
                        ? 'มิเตอร์รอบเดือนนี้ถูกจัดเก็บเรียบร้อยแล้ว'
                        : reading.status === 'pending_review'
                          ? 'ส่งข้อมูลมิเตอร์แล้ว กำลังรอเจ้าของตรวจสอบ'
                          : 'เจ้าของขอให้แก้ไขข้อมูลมิเตอร์',
                    statusBox,
                );
                node(
                    'p',
                    'รอบเดือน ' +
                        month +
                        ' · ' +
                        (select.value === 'water' ? 'น้ำประปา' : 'ไฟฟ้า') +
                        ' · เลขที่ส่ง ' +
                        reading.current_value,
                    statusBox,
                );
                if (reading.review_note) node('p', 'ความคิดเห็น: ' + reading.review_note, statusBox);
            }
        };
        select.onchange = update;
        update();
        $('meter-history-list')?.remove();
    };

    for (const input of document.querySelectorAll('input[type=datetime-local]')) DormUI.splitDateTime(input);
    LiffApp.openMeterCamera = async function () {
        if (this.cameraOpening) return;
        this.cameraOpening = true;
        let stream;
        let box;
        try {
            if (!navigator.mediaDevices?.getUserMedia)
                throw Error('ไม่พบกล้อง กรุณาเปิดผ่าน HTTPS และอนุญาตกล้องในการตั้งค่า LINE/เบราว์เซอร์');
            box = modal('ถ่ายภาพมิเตอร์');
            const video = node('video', undefined, box);
            video.autoplay = true;
            video.playsInline = true;
            video.muted = true;
            video.className = 'camera-video';
            const stop = () => {
                stream?.getTracks().forEach((track) => track.stop());
            };
            box.addEventListener('close', stop, { once: true });
            const capture = button(
                'ถ่ายภาพ',
                () => {
                    if (!video.videoWidth || !video.videoHeight) throw Error('กล้องยังไม่พร้อม');
                    const canvas = document.createElement('canvas');
                    const crop = DormDates.squareCrop(video.videoWidth, video.videoHeight);
                    const size = Math.min(1200, crop.size);
                    canvas.width = size;
                    canvas.height = size;
                    canvas
                        .getContext('2d')
                        .drawImage(video, crop.sx, crop.sy, crop.size, crop.size, 0, 0, size, size);
                    this.currentWaterPhotoBase64 = canvas.toDataURL('image/jpeg', 0.88);
                    const image = $('water-preview-img');
                    image.src = this.currentWaterPhotoBase64;
                    image.style.display = 'block';
                    $('camera-result').textContent =
                        'ถ่ายเมื่อ ' + new Date().toLocaleTimeString('th-TH', { hour12: false });
                    stop();
                    box.close();
                },
                box,
            );
            capture.disabled = true;
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' }, aspectRatio: { ideal: 1 } },
                audio: false,
            });
            if (!box.isConnected) {
                stop();
                return;
            }
            video.srcObject = stream;
            await video.play();
            capture.disabled = false;
        } catch (error) {
            stream?.getTracks().forEach((track) => track.stop());
            box?.close();
            DormUI.notice(
                error.name === 'NotAllowedError'
                    ? 'กรุณาอนุญาตใช้กล้องในการตั้งค่า LINE/เบราว์เซอร์ แล้วลองอีกครั้ง'
                    : error.message,
            );
        } finally {
            this.cameraOpening = false;
        }
    };
})();
