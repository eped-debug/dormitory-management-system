'use strict';
const path = require('node:path');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const QRCode = require('qrcode');
const { date } = require('./date');
let fontsReady = false;
function registerFonts() {
    if (fontsReady) return;
    for (const weight of ['Regular', 'Bold']) {
        const file = path.join(__dirname, '../..', 'assets/fonts', 'Sarabun-' + weight + '.ttf');
        if (!GlobalFonts.registerFromPath(file, 'DormSarabun')) throw Error('โหลดฟอนต์ใบแจ้งหนี้ไม่สำเร็จ');
    }
    fontsReady = true;
}
const money = (n) =>
    Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function thaiDate(value) {
    if (!value) return '-';
    const [y, m, d] = date(value).split('-').map(Number);
    return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + (y + 543);
}
function thaiMonth(value) {
    const [y, m] = date(value).split('-').map(Number);
    return (
        [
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
        ][m - 1] +
        ' ' +
        (y + 543)
    );
}
function wrap(ctx, value, maxWidth) {
    const result = [];
    for (const line of String(value ?? '').split(/\r?\n/)) {
        let current = '';
        for (const part of new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(line)) {
            if (current && ctx.measureText(current + part.segment).width > maxWidth) {
                result.push(current);
                current = '';
            }
            current += part.segment;
        }
        result.push(current);
    }
    return result;
}
async function renderInvoiceJPEG(inv) {
    registerFonts();
    const measure = createCanvas(1200, 100).getContext('2d');
    measure.font = '20px DormSarabun';
    const items = (inv.items || []).map((item) => ({
        ...item,
        lines: wrap(
            measure,
            item.item_name +
                (item.previous_value != null
                    ? ' (มิเตอร์ ' + item.previous_value + ' - ' + item.current_value + ')'
                    : ''),
            500,
        ),
    }));
    if (Number(inv.late_fee_amount) > 0)
        items.push({
            item_name: 'ค่าปรับชำระล่าช้า',
            quantity: 1,
            unit_price: inv.late_fee_amount,
            amount: inv.late_fee_amount,
            lines: ['ค่าปรับชำระล่าช้า'],
        });
    if (!items.length)
        items.push({
            quantity: 1,
            unit_price: inv.base_amount,
            amount: inv.base_amount,
            lines: ['ยอดใบแจ้งหนี้'],
        });
    const addressLines = wrap(
        measure,
        [inv.dorm_address, inv.dorm_phone ? 'โทร. ' + inv.dorm_phone : ''].filter(Boolean).join(' · '),
        1080,
    );
    const notes = String(inv.remarks || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .flatMap((s, i) => wrap(measure, /^\d+[).]\s*/.test(s) ? s : i + 1 + ') ' + s, 770));
    const itemHeight = items.reduce((n, item) => n + Math.max(44, item.lines.length * 29 + 14), 0);
    const tableY = 340 + (addressLines.length - 1) * 27;
    const footerY = tableY + 46 + itemHeight + 70;
    const height = Math.max(900, footerY + Math.max(260, notes.length * 28 + 70) + 70);
    if (height > 10000) throw Error('ใบแจ้งหนี้ยาวเกินขนาดรูปที่รองรับ กรุณาลดจำนวนรายการหรือหมายเหตุ');
    const canvas = createCanvas(1200, height),
        ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1200, height);
    ctx.textBaseline = 'top';
    function text(value, x, y, { size = 20, bold = false, align = 'left', color = '#111', maxWidth } = {}) {
        ctx.font = (bold ? 'bold ' : '') + size + 'px DormSarabun';
        ctx.textAlign = align;
        ctx.fillStyle = color;
        ctx.fillText(String(value ?? ''), x, y, maxWidth);
    }
    function line(x1, y1, x2, y2) {
        ctx.strokeStyle = '#222';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }
    text(String(inv.dorm_name || 'หอพัก').replace(/\u0e4c{2,}/gu, '\u0e4c'), 600, 40, {
        size: 34,
        bold: true,
        align: 'center',
        maxWidth: 1080,
    });
    addressLines.forEach((s, i) => text(s, 600, 88 + i * 27, { align: 'center', size: 19 }));
    const headY = 120 + (addressLines.length - 1) * 27;
    text('ใบแจ้งหนี้ / INVOICE', 600, headY, { size: 30, bold: true, align: 'center' });
    line(50, headY + 53, 1150, headY + 53);
    const infoY = headY + 76;
    text('ห้องพักเลขที่: ' + inv.room_number + ' (ชั้น ' + inv.floor + ')', 55, infoY, { bold: true });
    text('ประเภทห้อง: ' + (inv.room_type_name || '-'), 55, infoY + 32, { maxWidth: 590 });
    text('ชื่อผู้เช่า: ' + (inv.tenant_name || '-'), 55, infoY + 64, { maxWidth: 590 });
    text('ประจำรอบเดือน: ' + thaiMonth(inv.billing_month), 1145, infoY, { align: 'right', bold: true });
    text('วันที่ออกบิล: ' + thaiDate(inv.issued_at), 1145, infoY + 32, { align: 'right' });
    text('กำหนดชำระภายใน: ' + thaiDate(inv.due_date), 1145, infoY + 64, {
        align: 'right',
        bold: true,
        color: '#bd2535',
    });
    const columns = [50, 115, 645, 795, 955, 1150];
    ctx.fillStyle = '#f1f4f8';
    ctx.fillRect(50, tableY, 1100, 46);
    ['ลำดับ', 'รายการ', 'จำนวนหน่วย', 'ราคา/หน่วย', 'จำนวนเงิน (บาท)'].forEach((title, i) =>
        text(title, (columns[i] + columns[i + 1]) / 2, tableY + 12, {
            align: 'center',
            bold: true,
            size: 19,
        }),
    );
    let y = tableY + 46;
    items.forEach((item, i) => {
        const h = Math.max(44, item.lines.length * 29 + 14);
        text(i + 1, 82, y + 12, { align: 'center' });
        item.lines.forEach((s, j) => text(s, 128, y + 9 + j * 29, { size: 20 }));
        text(Number(item.quantity ?? 1).toLocaleString('th-TH'), 780, y + 12, { align: 'right' });
        text(money(item.unit_price), 940, y + 12, { align: 'right' });
        text(money(item.amount), 1134, y + 12, { align: 'right' });
        line(50, y + h, 1150, y + h);
        y += h;
    });
    for (const x of columns) line(x, tableY, x, y);
    line(50, tableY, 1150, tableY);
    line(50, tableY + 46, 1150, tableY + 46);
    ctx.fillStyle = '#f3f5f9';
    ctx.fillRect(50, y, 1100, 56);
    text('รวมจำนวนเงินทั้งสิ้น (Total Amount)', 660, y + 15, { align: 'right', bold: true, size: 22 });
    text(money(inv.total_amount) + ' บาท', 1133, y + 13, {
        align: 'right',
        bold: true,
        size: 25,
        color: '#23488b',
    });
    line(50, y + 56, 1150, y + 56);
    if (inv.promptpay_payload) {
        const qr = QRCode.create(inv.promptpay_payload, { errorCorrectionLevel: 'M' }).modules;
        const moduleSize = Math.floor(216 / (qr.size + 8)),
            side = moduleSize * (qr.size + 8),
            left = 55,
            top = footerY;
        ctx.fillStyle = '#000';
        for (let row = 0; row < qr.size; row++)
            for (let col = 0; col < qr.size; col++)
                if (qr.get(row, col))
                    ctx.fillRect(
                        left + (col + 4) * moduleSize,
                        top + (row + 4) * moduleSize,
                        moduleSize,
                        moduleSize,
                    );
        text('PromptPay พร้อมเพย์', left + side / 2, top + side + 5, {
            align: 'center',
            size: 18,
            bold: true,
            color: '#246d9a',
        });
        text(money(inv.total_amount) + ' บาท', left + side / 2, top + side + 32, {
            align: 'center',
            size: 17,
        });
    } else {
        text('ยังไม่ได้ตั้งค่าพร้อมเพย์', 55, footerY + 30, { size: 19, color: '#777' });
    }
    text('หมายเหตุและช่องทางชำระเงิน', 310, footerY, { bold: true, size: 21 });
    notes.forEach((s, i) => text(s, 310, footerY + 38 + i * 28, { size: 20 }));
    const bottom = height - 82;
    line(920, bottom, 1140, bottom);
    text('ผู้รับเงิน / ผู้จัดการ', 1030, bottom + 13, { align: 'center', size: 18 });
    const jpeg = await canvas.encode('jpeg', 88);
    if (jpeg.length > 1024 * 1024) throw Error('รูปใบแจ้งหนี้เกิน 1 MB กรุณาลดข้อความ');
    return jpeg;
}
module.exports = { renderInvoiceJPEG };
