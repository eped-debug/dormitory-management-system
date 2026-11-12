'use strict';
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const path = require('node:path');
const { PROJECT_ROOT } = require('../config/env');
GlobalFonts.registerFromPath(path.join(PROJECT_ROOT, 'assets/fonts/Sarabun-Bold.ttf'), 'MenuSarabun');

function menuDefinition(dormId, liffId, baseUrl, role, permissions = {}) {
    const link = (view, tenant) => {
        const url = new URL(tenant ? 'https://liff.line.me/' + liffId : baseUrl);
        url.searchParams.set('dorm_id', dormId);
        url.searchParams.set(tenant ? 'tab' : 'view', view);
        if (!tenant && view === 'tenants') url.searchParams.set('tenant_tab', 'pending');
        return url.href;
    };
    const tenant = [
        ['ข้อมูลผู้เช่า', 'profile'],
        ['ชำระเงิน', 'payment'],
        ['แจ้งซ่อม', 'repairs'],
        ['แจ้งเลขมิเตอร์', 'meter'],
        ['สถิติน้ำประปา/ไฟฟ้า', 'dashboard'],
    ];
    const manager = [
        ['จัดการแจ้งซ่อม', 'repairs', permissions.can_manage_repairs],
        ['ตรวจสอบการชำระเงิน', 'payments', permissions.can_verify_payments],
        [
            'บันทึกมิเตอร์',
            'meters',
            ['water', 'electric'].some((type) =>
                ['record', 'review', 'capture'].some((action) => permissions['can_' + action + '_' + type]),
            ),
        ],
        ['คำขอลงทะเบียน', 'tenants', permissions.can_review_registrations],
    ];
    const entries = role === 'tenant' ? tenant : manager.filter((item) => role === 'owner' || item[2]);
    const areas = entries.map(([label, view]) => ({
        action: { type: 'uri', label, uri: link(view, role === 'tenant') },
    }));
    if (role === 'tenant' || !areas.length)
        areas.push({
            action: { type: 'message', label: 'ติดต่อเจ้าหน้าที่', text: 'ต้องการติดต่อเจ้าหน้าที่หอพัก' },
        });
    const columns = Math.min(areas.length, areas.length > 4 ? 3 : 2);
    const rows = Math.ceil(areas.length / columns);
    areas.forEach((area, index) => {
        const x = Math.floor(((index % columns) * 2500) / columns);
        const right = Math.floor((((index % columns) + 1) * 2500) / columns);
        area.bounds = {
            x,
            y: Math.floor((Math.floor(index / columns) * 1686) / rows),
            width: right - x,
            height: Math.floor(1686 / rows),
        };
    });
    return {
        size: { width: 2500, height: 1686 },
        selected: true,
        name: 'DormDesk ' + role,
        chatBarText: 'เมนูหอพัก',
        areas,
    };
}

function menuImage(definition) {
    const canvas = createCanvas(2500, 1686);
    const context = canvas.getContext('2d');
    context.fillStyle = '#19231f';
    context.fillRect(0, 0, 2500, 1686);
    for (const [index, area] of definition.areas.entries()) {
        const { x, y, width, height } = area.bounds;
        context.fillStyle = index % 2 ? '#244536' : '#1d3b2d';
        context.fillRect(x + 6, y + 6, width - 12, height - 12);
        context.fillStyle = '#d7b574';
        context.font = 'bold 80px MenuSarabun';
        context.textAlign = 'center';
        context.fillText(String(index + 1), x + width / 2, y + height / 2 - 50);
        context.fillStyle = '#ffffff';
        context.font = 'bold 58px MenuSarabun';
        context.fillText(area.action.label, x + width / 2, y + height / 2 + 65, width - 60);
    }
    return canvas.toBuffer('image/png');
}

module.exports = { menuDefinition, menuImage };
