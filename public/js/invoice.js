// invoice.js - High-Precision Invoice Rendering & JPEG Generator with Dynamic PromptPay QR
// Matches the exact design of the sample invoice: สหกิจอพาร์ทเมนท์ ใบแจ้งหนี้

const InvoiceGenerator = {
    // CRC16-CCITT for PromptPay EMVCo
    crc16(data) {
        let crc = 0xffff;
        for (let i = 0; i < data.length; i++) {
            let c = data.charCodeAt(i);
            crc ^= c << 8;
            for (let j = 0; j < 8; j++) {
                if (crc & 0x8000) {
                    crc = ((crc << 1) ^ 0x1021) & 0xffff;
                } else {
                    crc = (crc << 1) & 0xffff;
                }
            }
        }
        return crc.toString(16).toUpperCase().padStart(4, '0');
    },

    // Standard Dynamic PromptPay QR Payload Generator
    generatePromptPayPayload(promptpayId, amount) {
        if (!promptpayId) return '';
        const cleanId = String(promptpayId).replace(/[^0-9]/g, '');
        let target = '';
        let tag = '';

        if (cleanId.length === 10) {
            target = '0066' + cleanId.substring(1);
            tag = '01';
        } else if (cleanId.length === 13) {
            target = cleanId;
            tag = '02';
        } else {
            return '';
        }

        const targetSubtag = tag + ('00' + target.length).slice(-2) + target;
        const subAid = '0016A000000677010111';
        const tag29Value = subAid + targetSubtag;
        const tag29 = '29' + ('00' + tag29Value.length).slice(-2) + tag29Value;

        let payload = '000201';
        payload += amount && parseFloat(amount) > 0 ? '010212' : '010211';
        payload += tag29;
        payload += '5303764'; // THB

        if (amount && parseFloat(amount) > 0) {
            const amtStr = parseFloat(amount).toFixed(2);
            payload += '54' + ('00' + amtStr.length).slice(-2) + amtStr;
        }

        payload += '5802TH';
        payload += '6304';
        payload += this.crc16(payload);

        return payload;
    },

    // Format Thai Date e.g. 30/8/2569
    formatThaiDate(dateStr) {
        if (!dateStr) return '-';
        const d = new Date(dateStr);
        const day = d.getDate();
        const month = d.getMonth() + 1;
        const yearThai = d.getFullYear() + 543;
        return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${yearThai}`;
    },

    // Format Thai Month Name e.g. กันยายน 2569
    formatThaiMonthYear(billingMonthStr) {
        if (!billingMonthStr) return '-';
        const monthNames = [
            'มกราคม',
            'กุมภาพันธ์',
            'มีนาคม',
            'เมษายน',
            'พฤษภาคม',
            'มิถุนายน',
            'กรกฎาคม',
            'สิงหาคม',
            'กันยายน',
            'ตุลาคม',
            'พฤศจิกายน',
            'ธันวาคม',
        ];
        const parts = billingMonthStr.split('-');
        if (parts.length >= 2) {
            const mIdx = parseInt(parts[1], 10) - 1;
            const yThai = parseInt(parts[0], 10) + 543;
            return `${monthNames[mIdx]} ${yThai}`;
        }
        return billingMonthStr;
    },

    formatMoney(val) {
        return Number(val || 0).toLocaleString('th-TH', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    },

    // Render HTML String matching standard apartment invoice layout
    buildInvoiceHTML(inv) {
        const esc = (value) =>
            String(value ?? '').replace(
                /[&<>"']/g,
                (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
            );
        const items = (inv.items || []).map((item) => ({ ...item }));
        if (!items.length)
            items.push({
                item_name: 'ยอดใบแจ้งหนี้',
                quantity: 1,
                unit_price: inv.base_amount || 0,
                amount: inv.base_amount || 0,
            });
        if (Number(inv.late_fee_amount) > 0)
            items.push({
                item_name: 'ค่าปรับชำระล่าช้า',
                quantity: 1,
                unit_price: inv.late_fee_amount,
                amount: inv.late_fee_amount,
            });
        const total = Number(
            inv.total_amount ??
                Number(inv.base_amount ?? items.reduce((sum, x) => sum + Number(x.amount || 0), 0)) +
                    Number(inv.base_amount != null ? inv.late_fee_amount || 0 : 0),
        );
        const payload = inv.promptpay_payload || this.generatePromptPayPayload(inv.promptpay_id, total);
        const cell = 'border:1px solid #333;padding:5px 8px;color:#111;line-height:19.33px';
        const rows = items
            .map(
                (item, i) =>
                    '<tr><td style="' +
                    cell +
                    ';text-align:center">' +
                    (i + 1) +
                    '</td><td style="' +
                    cell +
                    ';overflow-wrap:anywhere">' +
                    esc(item.item_name) +
                    (item.previous_value != null
                        ? ' (มิเตอร์ ' + esc(item.previous_value) + ' - ' + esc(item.current_value) + ')'
                        : '') +
                    '</td><td style="' +
                    cell +
                    ';text-align:right">' +
                    esc(Number(item.quantity ?? 1).toLocaleString('th-TH')) +
                    '</td><td style="' +
                    cell +
                    ';text-align:right">' +
                    this.formatMoney(item.unit_price) +
                    '</td><td style="' +
                    cell +
                    ';text-align:right">' +
                    this.formatMoney(item.amount) +
                    '</td></tr>',
            )
            .join('');
        const remarks = String(inv.remarks || inv.invoice_remarks || '')
            .split(/\r?\n/)
            .map((x) => x.trim().replace(/^\d+[.)]\s*/, ''))
            .filter(Boolean)
            .map((x, i) => '<div>' + esc(i + 1 + ') ' + x) + '</div>')
            .join('');
        return (
            '<div id="invoice-paper-target" class="invoice-paper" style="width:800px;min-height:641.33px;padding:26.67px 33.33px;background:#fff;color:#111;box-sizing:border-box;font-family:Sarabun,sans-serif;box-shadow:none;color-scheme:light">' +
            '<header style="text-align:center;background:#fff;color:#111;border:0"><div style="font-size:22.67px;line-height:30px;font-weight:700">' +
            esc(String(inv.dorm_name || 'หอพัก').replace(/\u0e4c{2,}/gu, '\u0e4c')) +
            '</div><div style="font-size:12.67px;line-height:18px;margin-top:6px;overflow-wrap:anywhere">' +
            esc(
                [inv.dorm_address, inv.dorm_phone ? 'โทร. ' + inv.dorm_phone : '']
                    .filter(Boolean)
                    .join(' · '),
            ) +
            '</div><div style="font-size:20px;font-weight:700;line-height:27px">ใบแจ้งหนี้ / INVOICE</div></header>' +
            '<hr style="border:0;border-top:1px solid #333;margin:14px 0 12px">' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;font-size:13.33px;line-height:21.33px;margin-bottom:30px"><div><div style="font-weight:700">ห้องพักเลขที่: ' +
            esc(inv.room_number) +
            ' (ชั้น ' +
            esc(inv.floor) +
            ')</div><div>ประเภทห้อง: ' +
            esc(inv.room_type_name || '-') +
            '</div><div>ชื่อผู้เช่า: ' +
            esc(inv.tenant_name || '-') +
            '</div></div><div style="text-align:right"><div style="font-weight:700">ประจำรอบเดือน: ' +
            esc(this.formatThaiMonthYear(inv.billing_month)) +
            '</div><div>วันที่ออกบิล: ' +
            esc(this.formatThaiDate(inv.issued_at)) +
            '</div><div style="font-weight:700;color:#bd2535">กำหนดชำระภายใน: ' +
            esc(this.formatThaiDate(inv.due_date)) +
            '</div></div></div>' +
            '<table style="width:100%;border-collapse:collapse;font-size:13.33px;color:#111;table-layout:fixed"><colgroup><col style="width:5.91%"><col style="width:48.18%"><col style="width:13.64%"><col style="width:14.55%"><col style="width:17.72%"></colgroup><thead><tr style="background:#f1f4f8">' +
            ['ลำดับ', 'รายการ', 'จำนวนหน่วย', 'ราคา/หน่วย', 'จำนวนเงิน (บาท)']
                .map(
                    (x) =>
                        '<th style="' +
                        cell +
                        ';background:#f1f4f8;text-align:center;font-size:12.67px">' +
                        x +
                        '</th>',
                )
                .join('') +
            '</tr></thead><tbody>' +
            rows +
            '</tbody><tfoot><tr style="background:#f3f5f9;border-bottom:1px solid #333"><td colspan="4" style="text-align:center;padding:10px;font-size:14.67px;font-weight:700;color:#111;background:#f3f5f9">รวมจำนวนเงินทั้งสิ้น (Total Amount)</td><td style="text-align:right;padding:8px 10px;font-size:16.67px;font-weight:700;color:#23488b;background:#f3f5f9;white-space:nowrap">' +
            this.formatMoney(total) +
            ' บาท</td></tr></tfoot></table>' +
            '<footer style="position:relative;display:grid;grid-template-columns:173.33px 1fr;gap:0;margin-top:14px;min-height:190px;padding-bottom:46px;background:#fff;color:#111;border:0;text-align:left"><div style="text-align:center;width:144px">' +
            (payload
                ? '<div style="padding:12px 17px 6px"><div id="invoice-qr-canvas-holder" style="width:110px;height:110px"></div></div><div style="font-size:12px;font-weight:700;color:#246d9a">PromptPay พร้อมเพย์</div><div style="font-size:11.33px">' +
                  this.formatMoney(total) +
                  ' บาท</div>'
                : '<div style="font-size:12px;color:#777">ยังไม่ได้ตั้งค่าพร้อมเพย์</div>') +
            '</div><div style="font-size:13.33px;line-height:19px;overflow-wrap:anywhere"><div style="font-size:14px;font-weight:700;margin-bottom:8px">หมายเหตุและช่องทางชำระเงิน</div>' +
            remarks +
            '</div><div style="position:absolute;bottom:0;right:6px;width:146.67px;text-align:center;border-top:1px solid #333;padding-top:8px;font-size:12px">ผู้รับเงิน / ผู้จัดการ</div></footer></div>'
        );
    },

    // Render and append QR Code to container
    renderQRCode(holderId, payload) {
        const holder = document.getElementById(holderId);
        if (!holder || !payload) return;
        holder.innerHTML = '';
        if (typeof QRCode !== 'undefined') {
            new QRCode(holder, {
                text: payload,
                width: 110,
                height: 110,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.M,
            });
        }
    },

    // Convert to JPEG high-res image
    async exportToJPEG(elementId, fileName = 'Invoice') {
        const el = document.getElementById(elementId);
        if (!el) {
            DormUI.notice('ไม่พบส่วนแสดงผลใบแจ้งหนี้');
            return null;
        }

        try {
            if (typeof html2canvas === 'undefined') {
                await this.loadHtml2Canvas();
            }

            const canvas = await html2canvas(el, {
                scale: 2.5,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false,
            });

            const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.95);

            // Trigger download
            const link = document.createElement('a');
            link.download = `${fileName}.jpg`;
            link.href = jpegDataUrl;
            link.click();

            return jpegDataUrl;
        } catch (err) {
            console.error('Error generating invoice JPEG:', err);
            DormUI.notice('เกิดข้อผิดพลาดในการสร้างรูปภาพใบแจ้งหนี้: ' + err.message);
            return null;
        }
    },

    loadHtml2Canvas() {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    },
};
