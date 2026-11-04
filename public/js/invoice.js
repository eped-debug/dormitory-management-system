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
        return `${day}/${month}/${yearThai}`;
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
        const escape = (value) =>
            String(value ?? '').replace(
                /[&<>"']/g,
                (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
            );
        inv = { ...inv };
        for (const key of [
            'dorm_name',
            'dorm_address',
            'dorm_phone',
            'room_number',
            'room_type_name',
            'tenant_name',
        ])
            if (inv[key]) inv[key] = escape(inv[key]);
        inv.items = (inv.items || []).map((item) => ({ ...item, item_name: escape(item.item_name) }));
        const dormName = inv.dorm_name || 'สหกิจอพาร์ทเมนท์';
        const dormAddress = inv.dorm_address || '';
        const dormPhone = inv.dorm_phone ? `โทร. ${inv.dorm_phone}` : '';
        const roomNo = inv.room_number || '-';
        const floor = inv.floor || '-';
        const roomType = inv.room_type_name || 'ห้องมาตรฐาน';
        const tenantName = inv.tenant_name || '-';
        const invDate = this.formatThaiDate(inv.issued_at || new Date());
        const dueDate = this.formatThaiDate(inv.due_date);
        const monthThai = this.formatThaiMonthYear(inv.billing_month);

        let items = inv.items || [];

        // Extract room rent, electric, water, common, others
        let roomRent = 0;
        let elecItem = null;
        let waterItem = null;
        let otherItems = [];

        items.forEach((item) => {
            const name = item.item_name || '';
            if (name.includes('เช่า') || name.includes('ห้อง')) {
                roomRent = parseFloat(item.amount || item.unit_price || 0);
            } else if (name.includes('ไฟ')) {
                elecItem = item;
            } else if (name.includes('น้ำ')) {
                waterItem = item;
            } else {
                otherItems.push(item);
            }
        });

        // Fallbacks if items array is empty
        if (!elecItem && (inv.electric_amount || inv.electric_units)) {
            elecItem = {
                previous_value: inv.electric_prev_meter || 0,
                current_value: inv.electric_curr_meter || 0,
                consumption_units: inv.electric_units || 0,
                unit_price: inv.electric_rate_per_unit || 8,
                amount: inv.electric_amount || 0,
            };
        }
        if (!waterItem && (inv.water_amount || inv.water_units)) {
            waterItem = {
                previous_value: inv.water_prev_meter || 0,
                current_value: inv.water_curr_meter || 0,
                consumption_units: inv.water_units || 0,
                unit_price: inv.water_rate_per_unit || 20,
                amount: inv.water_amount || 0,
            };
        }

        const elecPrev = Math.round(parseFloat(elecItem ? elecItem.previous_value : 0));
        const elecCurr = Math.round(parseFloat(elecItem ? elecItem.current_value : 0));
        const elecUnits = parseFloat(elecItem ? elecItem.consumption_units || elecCurr - elecPrev : 0);
        const elecRate = parseFloat(elecItem ? elecItem.unit_price : 8);
        const elecAmount = parseFloat(elecItem ? elecItem.amount : elecUnits * elecRate);

        const waterPrev = Math.round(parseFloat(waterItem ? waterItem.previous_value : 0));
        const waterCurr = Math.round(parseFloat(waterItem ? waterItem.current_value : 0));
        const waterUnits = parseFloat(waterItem ? waterItem.consumption_units || waterCurr - waterPrev : 0);
        const waterRate = parseFloat(waterItem ? waterItem.unit_price : 20);
        const waterAmount = parseFloat(waterItem ? waterItem.amount : waterUnits * waterRate);

        const totalAmount = parseFloat(
            inv.total_amount ?? inv.base_amount ?? roomRent + elecAmount + waterAmount,
        );

        // PromptPay payload & QR
        const promptpayId = inv.promptpay_id || '';
        const ppPayload = this.generatePromptPayPayload(promptpayId, totalAmount);

        // Remarks
        const escapeText = (value) =>
            String(value).replace(
                /[&<>"']/g,
                (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
            );
        const extra = String(inv.remarks || inv.invoice_remarks || '')
            .split('\n')
            .map((x) => x.trim().replace(/^\d+[.)]\s*/, ''))
            .filter(Boolean);
        const formattedRemarks = extra
            .map((line, i) => '<div>' + (i + 1) + ') ' + escapeText(line) + '</div>')
            .join('');

        let rowsHtml = `
            <tr>
                <td class="invoice-center">1</td>
                <td>อัตราค่าเช่าห้องพัก (${roomType})</td>
                <td class="invoice-right">1</td>
                <td class="invoice-right">${this.formatMoney(roomRent)}</td>
                <td class="invoice-right">${this.formatMoney(roomRent)}</td>
            </tr>
            <tr>
                <td class="invoice-center">2</td>
                <td>ค่ากระแสไฟฟ้า (มิเตอร์: ${elecPrev} - ${elecCurr})</td>
                <td class="invoice-right">${elecUnits}</td>
                <td class="invoice-right">${this.formatMoney(elecRate)}</td>
                <td class="invoice-right">${this.formatMoney(elecAmount)}</td>
            </tr>
            <tr>
                <td class="invoice-center">3</td>
                <td>ค่าน้ำประปา (มิเตอร์: ${waterPrev} - ${waterCurr})</td>
                <td class="invoice-right">${waterUnits}</td>
                <td class="invoice-right">${this.formatMoney(waterRate)}</td>
                <td class="invoice-right">${this.formatMoney(waterAmount)}</td>
            </tr>
        `;

        let itemIndex = 4;
        if (Number(inv.late_fee_amount) > 0)
            otherItems.push({
                item_name: 'ค่าปรับล่าช้า',
                quantity: 1,
                unit_price: Number(inv.late_fee_amount),
                amount: Number(inv.late_fee_amount),
            });
        otherItems.forEach((item) => {
            rowsHtml += `
                <tr>
                    <td class="invoice-center">${itemIndex++}</td>
                    <td>${item.item_name}</td>
                    <td class="invoice-right">${item.quantity || 1}</td>
                    <td class="invoice-right">${this.formatMoney(item.unit_price)}</td>
                    <td class="invoice-right">${this.formatMoney(item.amount)}</td>
                </tr>
            `;
        });

        // Add padding rows for standard visual invoice sheet
        const paddingCount = Math.max(0, 5 - itemIndex);
        for (let i = 0; i < paddingCount; i++) {
            rowsHtml += `
                <tr style="height: 32px;">
                    <td style="border-bottom: 1px solid #000;"></td>
                    <td style="border-bottom: 1px solid #000;"></td>
                    <td style="border-bottom: 1px solid #000;"></td>
                    <td style="border-bottom: 1px solid #000;"></td>
                    <td style="border-bottom: 1px solid #000;"></td>
                </tr>
            `;
        }

        return `
            <div id="invoice-paper-target" class="invoice-paper" style="background: #ffffff; width: 750px; padding: 36px; border: 1px solid #cbd5e1; box-shadow: 0 4px 20px rgba(0,0,0,0.06); font-family: 'Sarabun', 'Prompt', sans-serif; color: #000000; position: relative;">
                
                <!-- HEADER -->
                <div style="text-align: center; margin-bottom: 24px; border-bottom: 2px solid #000; padding-bottom: 16px;">
                    <h2 style="font-size: 24px; font-weight: 700; margin: 0; color: #1e293b;">${dormName}</h2>
                    <div style="font-size: 14px; margin-top: 4px;">${dormAddress} ${dormPhone}</div>
                    <div style="font-size: 22px; font-weight: 800; letter-spacing: 2px; margin-top: 8px;">ใบแจ้งหนี้ / INVOICE</div>
                </div>

                <!-- INFO GRID -->
                <div style="display: flex; justify-content: space-between; margin-bottom: 18px; font-size: 14px; line-height: 1.8;">
                    <div>
                        <div><b>ห้องพักเลขที่:</b> <span style="font-size: 18px; font-weight: 700; color: #2563eb;">${roomNo}</span> (ชั้น ${floor})</div>
                        <div><b>ประเภทห้อง:</b> ${roomType}</div>
                        <div><b>ชื่อผู้เช่า:</b> ${tenantName}</div>
                    </div>
                    <div style="text-align: right;">
                        <div><b>ประจำรอบเดือน:</b> <span style="font-weight: 700;">${monthThai}</span></div>
                        <div><b>วันที่ออกบิล:</b> ${invDate}</div>
                        <div><b>กำหนดชำระภายใน:</b> <span style="font-weight: 700; color: #dc2626;">${dueDate}</span></div>
                    </div>
                </div>

                <!-- ITEMS TABLE -->
                <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px; border: 1px solid #000;">
                    <thead>
                        <tr style="background: #f8fafc; border-bottom: 2px solid #000;">
                            <th style="width: 45px; border: 1px solid #000; text-align: center; padding: 8px 4px;">ลำดับ</th>
                            <th style="border: 1px solid #000; text-align: center; padding: 8px;">รายการ</th>
                            <th style="width: 100px; border: 1px solid #000; text-align: center; padding: 8px 4px;">จำนวนหน่วย</th>
                            <th style="width: 120px; border: 1px solid #000; text-align: center; padding: 8px 4px;">ราคา/หน่วย</th>
                            <th style="width: 140px; border: 1px solid #000; text-align: center; padding: 8px 4px;">จำนวนเงิน (บาท)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                        <tr style="border-top: 2px solid #000; font-weight: 700; background: #fafafa;">
                            <td colspan="3" style="text-align: center; padding: 12px; font-size: 16px; border: 1px solid #000;">
                                รวมจำนวนเงินทั้งสิ้น (Total Amount)
                            </td>
                            <td colspan="2" style="text-align: right; padding: 12px; font-size: 20px; color: #1e3a8a; border: 1px solid #000;">
                                ${this.formatMoney(totalAmount)} บาท
                            </td>
                        </tr>
                    </tbody>
                </table>

                <!-- FOOTER / PROMPTPAY & SIGNATURE -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-top: 24px;">
                    <!-- Remarks & Dynamic PromptPay QR -->
                    <div style="display: flex; gap: 16px; flex: 1;">
                        ${
                            promptpayId
                                ? `
                        <div style="text-align: center; border: 1px solid #cbd5e1; padding: 8px; border-radius: 8px; background: #ffffff;">
                            <div id="invoice-qr-canvas-holder" style="width: 110px; height: 110px; display: flex; align-items: center; justify-content: center; margin: 0 auto;"></div>
                            <div style="font-size: 11px; font-weight: 700; margin-top: 4px; color: #0284c7;">PromptPay สแกนจ่าย</div>
                            <div style="font-size: 10px; color: #64748b;">${this.formatMoney(totalAmount)} ฿</div>
                        </div>
                        `
                                : ''
                        }

                        <div style="font-size: 12px; color: #334155; line-height: 1.6; max-width: 380px;">
                            <div style="font-weight: 700; margin-bottom: 4px; color: #0f172a;">หมายเหตุและช่องทางการชำระเงิน:</div>
                            ${formattedRemarks}
                        </div>
                    </div>

                    <!-- Signature Box -->
                    <div style="text-align: center; width: 180px; margin-top: 36px;">
                        <div style="border-bottom: 1px dotted #000; height: 30px; margin-bottom: 6px;"></div>
                        <div style="font-size: 13px;">ผู้รับเงิน / ผู้มีอำนาจ</div>
                        <div style="font-size: 12px; color: #64748b; margin-top: 2px;">วันที่ ...../...../..........</div>
                    </div>
                </div>

            </div>
        `;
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
