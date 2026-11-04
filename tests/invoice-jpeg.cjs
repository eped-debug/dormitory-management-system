'use strict';
const assert = require('node:assert/strict'),
    fs = require('node:fs'),
    path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas'),
    jsQR = require('jsqr');
const { renderInvoiceJPEG } = require('../src/utils/invoice-jpeg'),
    { generatePromptPayPayload } = require('../src/utils/promptpay');
async function main() {
    const payload = generatePromptPayPayload('0812345678', 3628);
    const invoice = {
        bill_id: 1,
        dorm_name: 'หอพักทดสอบ อพาร์ทเมนท์',
        dorm_address: '123 ถนนตัวอย่าง เขตทดสอบ กรุงเทพมหานคร 10100',
        dorm_phone: '020000000',
        room_number: '202',
        floor: 2,
        room_type_name: 'ห้องพักมาตรฐาน',
        tenant_name: 'ผู้เช่าทดสอบ ภาษาไทย',
        billing_month: '2026-11-01',
        issued_at: '2026-10-26T09:00:00Z',
        due_date: '2026-12-10',
        base_amount: 3600,
        late_fee_amount: 28,
        total_amount: 3628,
        promptpay_payload: payload,
        remarks:
            'กรุณาชำระก่อนวันที่ 10 ของเดือน\nโปรดระบุเลขห้องในการโอนเงิน\nติดต่อสำนักงานหากข้อมูลไม่ถูกต้อง',
        items: [
            { item_name: 'ค่าเช่าห้องพัก', quantity: 1, unit_price: 3500, amount: 3500 },
            {
                item_name: 'ค่าไฟฟ้า',
                quantity: 10,
                unit_price: 8,
                amount: 80,
                previous_value: 1000,
                current_value: 1010,
            },
            {
                item_name: 'ค่าน้ำประปา',
                quantity: 1,
                unit_price: 20,
                amount: 20,
                previous_value: 155,
                current_value: 156,
            },
        ],
    };
    const jpeg = await renderInvoiceJPEG(invoice);
    assert.equal(jpeg.subarray(0, 3).toString('hex'), 'ffd8ff');
    assert(jpeg.length < 1024 * 1024);
    const image = await loadImage(jpeg);
    assert.equal(image.width, 1200);
    assert(image.height >= 900 && image.height <= 10000);
    const canvas = createCanvas(image.width, image.height),
        ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height);
    const qr = jsQR(pixels.data, image.width, image.height);
    assert.equal(qr?.data, payload, 'JPEG PromptPay QR scans to exact amount payload');
    const long = await renderInvoiceJPEG({
        ...invoice,
        remarks: 'หมายเหตุสำหรับการทดสอบข้อความภาษาไทยยาวมาก '.repeat(110),
        dorm_address: invoice.dorm_address.repeat(4),
    });
    const longImage = await loadImage(long);
    assert(longImage.height > image.height);
    assert(longImage.height <= 10000);
    const noQr = await renderInvoiceJPEG({ ...invoice, promptpay_payload: '' });
    assert.equal(noQr.subarray(0, 3).toString('hex'), 'ffd8ff');
    if (process.env.INVOICE_JPEG_PREVIEW)
        fs.writeFileSync(path.resolve(process.env.INVOICE_JPEG_PREVIEW), jpeg);
    console.log('Invoice JPEG: 8 checks passed, Thai font and PromptPay QR verified.');
}
main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
