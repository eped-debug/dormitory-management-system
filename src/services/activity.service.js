'use strict';
const model = require('../models/activity.model');
const { reply } = require('../utils/response');
const { fail } = require('../utils/errors');
const modules = {
    rooms: { title: 'ข้อมูลห้องพัก', permissions: ['can_manage_rooms'] },
    tenants: {
        title: 'ข้อมูลผู้เช่าและลงทะเบียน',
        permissions: ['can_manage_tenancies', 'can_review_registrations'],
    },
    meters: {
        title: 'ข้อมูลมิเตอร์',
        permissions: [
            'can_capture_water',
            'can_capture_electric',
            'can_record_water',
            'can_record_electric',
            'can_review_water',
            'can_review_electric',
        ],
    },
    invoices: {
        title: 'ข้อมูลค่าใช้จ่ายและใบแจ้งหนี้',
        permissions: ['can_manage_bills', 'can_send_notifications'],
    },
    payments: { title: 'ข้อมูลการชำระเงิน', permissions: ['can_verify_payments'] },
    repairs: { title: 'ข้อมูลแจ้งซ่อมและนัดหมาย', permissions: ['can_manage_repairs'] },
    staff: { title: 'ข้อมูลเจ้าหน้าที่และสิทธิ์', permissions: [] },
    settings: { title: 'ข้อมูลตั้งค่าหอพักและ LINE', permissions: [] },
};
function classify(url) {
    if (/line-menu/.test(url)) return ['settings', 'admins'];
    if (/line-connection|rich-menu/.test(url)) return ['settings', 'line_oa_channels'];
    if (/document-requirements/.test(url)) return ['settings', 'dorm_document_requirements'];
    if (/meter-permissions/.test(url)) return ['settings', 'dorm_meter_permissions'];
    if (/settings/.test(url)) return ['settings', 'dorm_settings'];
    if (/staff.*registrations/.test(url)) return ['staff', 'staff_registrations'];
    if (/staff/.test(url)) return ['staff', 'dorm_memberships'];
    if (/registrations/.test(url)) return ['tenants', 'tenant_registrations'];
    if (/tenancies/.test(url)) return ['tenants', 'tenancies'];
    if (/documents/.test(url)) return ['tenants', 'tenant_registration_documents'];
    if (/tenants/.test(url)) return ['tenants', 'tenants'];
    if (/meter-photos/.test(url)) return ['meters', 'meter_photo_batches'];
    if (/meters/.test(url)) return ['meters', 'meter_readings'];
    if (/payments/.test(url)) return ['payments', 'payments'];
    if (/issues|appointments|issue-requests/.test(url)) return ['repairs', 'issues'];
    if (/announcements/.test(url)) return ['invoices', 'price_announcements'];
    if (/policies/.test(url)) return ['settings', 'dorms'];
    if (/charge-types|common-rates/.test(url)) return ['invoices', 'dorm_charge_types'];
    if (/room-types.*price/.test(url)) return ['invoices', 'room_type_prices'];
    if (/invoices/.test(url)) return ['invoices', 'bills'];
    if (/room-types/.test(url)) return ['rooms', 'room_types'];
    if (/rooms/.test(url)) return ['rooms', 'rooms'];
    if (/dormitories/.test(url)) return ['settings', 'dorms'];
    return null;
}
module.exports = ({ pool }) => {
    async function allowed(context) {
        const scope = await model.scope(pool, context.dormId, context.actor);
        if (!scope) throw fail('ไม่มีสิทธิ์เข้าถึงหอพักนี้', 403);
        return Object.keys(modules).filter(
            (k) => scope.owner || modules[k].permissions.some((p) => scope.permissions[p]),
        );
    }
    async function history(context) {
        const permitted = await allowed(context);
        const selected = context.query.module;
        if (selected && !permitted.includes(selected)) throw fail('ไม่มีสิทธิ์ดูประวัติเมนูนี้', 403);
        const before = context.query.before ? Number(context.query.before) : null;
        if (before !== null && (!Number.isSafeInteger(before) || before < 1))
            throw fail('เลขหน้าประวัติไม่ถูกต้อง');
        const rows = await model.list(pool, context.dormId, selected ? [selected] : permitted, before, 51);
        return reply(
            { activities: rows.slice(0, 50), next_before: rows.length > 50 ? rows[49].audit_log_id : null },
            200,
        );
    }
    async function badges(context) {
        const permitted = await allowed(context);
        const n = await model.counts(pool, context.dormId);
        const scope = await model.scope(pool, context.dormId, context.actor);
        return reply(
            {
                counts: {
                    registrations:
                        scope.owner || scope.permissions.can_review_registrations ? n.registrations : 0,
                    payments: permitted.includes('payments') ? n.payments : 0,
                    repairs: permitted.includes('repairs') ? n.repairs : 0,
                },
            },
            200,
        );
    }
    async function record(context, method, url, result) {
        if (
            !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ||
            result.status < 200 ||
            result.status >= 300 ||
            result.body?.error
        )
            return;
        if (/\/search$|\/preview$|webhook-check|connection-proof/.test(url)) return;
        const group = classify(url);
        const dorm = Number(context.dormId || context.lineDormId || result.body?.dorm_id);
        if (!group || !dorm) return;
        const [module, table] = group;
        let actorContext = { ...context, dormId: dorm };
        if (!context.actor && context.lineUserId)
            actorContext.auditTenantId = await model.tenant(pool, dorm, context.lineUserId);
        // A small allow-list: never persist credentials, tokens, pictures, or arbitrary request bodies.
        const labels = {
            full_name: 'ชื่อ',
            phone: 'เบอร์โทร',
            status: 'สถานะ',
            review_note: 'ผลตรวจ',
            reason: 'เหตุผล',
            price: 'ราคา',
            effective_from: 'วันที่มีผล',
            permissions: 'สิทธิ์',
            is_active: 'การเปิดใช้งาน',
            room_number: 'เลขห้อง',
            utility_type: 'ประเภทมิเตอร์',
            current_value: 'เลขมิเตอร์',
            reading_value: 'เลขมิเตอร์',
            billing_month: 'รอบเดือน',
            scheduled_at: 'เวลานัดหมาย',
            decision: 'ผลพิจารณา',
            equipment: 'อุปกรณ์',
            equipment_ids: 'รายการอุปกรณ์',
        };
        const fields = Object.keys(context.input || {})
            .filter((k) => labels[k])
            .map((k) => labels[k]);
        const changes = {};
        for (const key of [
            'status',
            'is_active',
            'price',
            'effective_from',
            'utility_type',
            'current_value',
            'reading_value',
            'billing_month',
            'scheduled_at',
            'decision',
        ]) {
            const v = context.input?.[key];
            if ((typeof v === 'string' && v.length <= 100) || typeof v === 'number' || typeof v === 'boolean')
                changes[labels[key]] = v;
        }
        const action =
            method === 'DELETE'
                ? 'ลบหรือระงับ'
                : /approve|review/.test(url)
                  ? 'ตรวจสอบ'
                  : method === 'POST'
                    ? 'ทำรายการ'
                    : 'แก้ไข';
        const id =
            Number(
                context.params?.id ||
                    context.params?.tenantId ||
                    context.params?.membershipId ||
                    context.params?.registrationId ||
                    context.input?.membership_id,
            ) || null;
        await model.record(pool, actorContext, module, action + modules[module].title, {
            table,
            id,
            fields,
            changes,
        });
    }
    return { history, badges, record };
};
