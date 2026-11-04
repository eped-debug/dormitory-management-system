'use strict';
module.exports = () => {
    const fs = require('node:fs'),
        path = require('node:path'),
        crypto = require('node:crypto');
    const billing = require('../models/billing.model'),
        metadata = require('../models/invoice-metadata.model');
    const { audit } = require('./audit.service'),
        { date } = require('../utils/date'),
        { PROJECT_ROOT } = require('../config/env');
    const { generatePromptPayPayload } = require('../utils/promptpay'),
        { saveBase64File } = require('../utils/uploads');
    async function ensure(db, billId, total, dormId) {
        const invoice = (await billing.findBillsForGetInvoice(db, [billId])).rows[0];
        if (!invoice) throw Error('ไม่พบใบแจ้งหนี้');
        Object.assign(invoice, total, await metadata.get(db, billId));
        invoice.billing_month = date(invoice.billing_month);
        invoice.due_date = date(invoice.due_date);
        invoice.items = (await billing.findBillItemsForGetInvoice(db, [billId])).rows;
        invoice.promptpay_payload = generatePromptPayPayload(invoice.promptpay_id, total.total_amount);
        const fingerprint = crypto
            .createHash('sha256')
            .update(
                JSON.stringify({
                    renderer: 'jpeg-reference-v2',
                    bill: invoice.bill_id,
                    dorm: invoice.dorm_name,
                    address: invoice.dorm_address,
                    phone: invoice.dorm_phone,
                    room: invoice.room_number,
                    floor: invoice.floor,
                    type: invoice.room_type_name,
                    tenant: invoice.tenant_name,
                    month: invoice.billing_month,
                    due: invoice.due_date,
                    issued: invoice.issued_at,
                    remarks: invoice.remarks,
                    items: invoice.items,
                    total,
                    qr: invoice.promptpay_payload,
                }),
            )
            .digest('hex');
        const previous = (
            await db.query(
                "SELECT new_data FROM audit_logs WHERE target_table='bills' AND target_id=$1 AND action='invoice.image' ORDER BY audit_log_id DESC LIMIT 1",
                [billId],
            )
        ).rows[0]?.new_data;
        if (
            previous?.fingerprint === fingerprint &&
            /^\/uploads\/invoices\/[a-zA-Z0-9_.-]+\.jpg$/.test(previous.image_url || '') &&
            fs.existsSync(path.join(PROJECT_ROOT, 'public', previous.image_url))
        )
            return previous.image_url;
        const jpeg = await require('../utils/invoice-jpeg').renderInvoiceJPEG(invoice);
        const image = saveBase64File(
            'data:image/jpeg;base64,' + jpeg.toString('base64'),
            'invoices',
            'inv_' + billId,
        );
        if (!image) throw Error('บันทึกใบแจ้งหนี้ JPEG ไม่สำเร็จ');
        await audit(db, { dormId, system: true }, 'invoice.image', 'bills', billId, {
            image_url: image,
            fingerprint,
            renderer: 'jpeg-reference-v2',
        });
        return image;
    }
    return { ensure };
};
