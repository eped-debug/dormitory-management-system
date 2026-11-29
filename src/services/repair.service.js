'use strict';
module.exports = function createRepairService(ctx) {
    const model = require('../models/repair.model');
    const { pool } = ctx;
    const { reply } = require('../utils/response');
    const { fail } = require('../utils/errors');
    const tx = require('../models/transaction');
    const { lineConfig } = require('../config/line');
    const { publicUrl } = require('../config/line');
    const crypto = require('node:crypto');
    const { audit } = require('./audit.service');
    async function listIssues(context) {
        const status = context.query.status || 'active';
        if (!['all', 'active', 'pending', 'in_progress', 'done', 'cancelled'].includes(status))
            throw fail('สถานะงานซ่อมไม่ถูกต้อง');
        const all = (await model.findIssuesForListIssues(pool, [context.dormId])).rows;
        const active = all.filter((i) => ['pending', 'in_progress'].includes(i.status));
        const issues =
            status === 'all' ? all : status === 'active' ? active : all.filter((i) => i.status === status);
        return reply(
            {
                issues,
                all_active: active,
            },
            200,
        );
    }

    async function updateIssue(context) {
        const b = context.input;
        if (!['pending', 'in_progress', 'done', 'cancelled'].includes(b.status))
            throw fail('สถานะไม่ถูกต้อง');
        if (b.status === 'cancelled' && !b.reason?.trim()) throw fail('กรุณาระบุเหตุผลที่ปฏิเสธหรือยกเลิก');
        const appointment = b.appointment_date
            ? new Date(
                  /(Z|[+-]\d\d:\d\d)$/.test(b.appointment_date)
                      ? b.appointment_date
                      : b.appointment_date + ':00+07:00',
              )
            : null;
        if (
            appointment &&
            (!Number.isFinite(appointment.getTime()) ||
                appointment <= new Date() ||
                ['done', 'cancelled'].includes(b.status))
        )
            throw fail('วันนัดต้องอยู่ในอนาคต และงานยังไม่สิ้นสุด');
        await tx(pool, async (db) => {
            const issue = (await model.findIssuesForUpdateIssue(db, [context.params.id])).rows[0];
            if (!issue || ['done', 'cancelled'].includes(issue.status)) throw fail('รายการซ่อมสิ้นสุดแล้ว');
            if (b.status === 'done') {
                const requests = require('../models/review-request.model');
                const previous = (
                    await requests.latestRequest(db, context.dormId, 'issues', issue.issue_id, [
                        'issue.completion_requested',
                        'issue.update',
                    ])
                ).rows[0];
                if (previous?.action === 'issue.completion_requested') return;
                await model.updateIssuesForUpdateIssue(db, [
                    'in_progress',
                    null,
                    context.actor.admin_id,
                    issue.issue_id,
                ]);
                await audit(db, context, 'issue.completion_requested', 'issues', issue.issue_id, {});
                return;
            }
            await model.updateIssuesForUpdateIssue(db, [
                b.status,
                b.reason || null,
                context.actor.admin_id,
                issue.issue_id,
            ]);
            if (appointment) {
                await model.updateIssueAppointmentsForUpdateIssue(db, [issue.issue_id]);
                const a = (
                    await model.insertIssueAppointmentsForUpdateIssue(db, [
                        issue.issue_id,
                        appointment,
                        context.actor.admin_id,
                    ])
                ).rows[0];
                const config = await lineConfig(context.dormId, pool);
                const link = new URL(
                    config.liff_id
                        ? `https://liff.line.me/${config.liff_id}`
                        : `${publicUrl()}/liff-app.html`,
                );
                link.searchParams.set('dorm_id', String(context.dormId));
                link.searchParams.set('tab', 'repairs');
                const appointmentLink = (action) => {
                    const url = new URL(link.href);
                    url.searchParams.set('issue_id', String(issue.issue_id));
                    url.searchParams.set('appointment_id', String(a.appointment_id));
                    url.searchParams.set('appointment_action', action);
                    return url.href;
                };
                await model.insertLineNotificationsForUpdateIssue(db, [
                    issue.tenant_id,
                    issue.issue_id,
                    a.appointment_id,
                    `appointment:${a.appointment_id}`,
                    JSON.stringify({
                        messages: [
                            {
                                type: 'text',
                                text: `นัดหมายซ่อม ${appointment.toLocaleString('th-TH', {
                                    timeZone: 'Asia/Bangkok',
                                })}\nเลือกปุ่มด้านล่างเพื่อยืนยัน เลื่อน หรือยกเลิกนัด`,
                                quickReply: {
                                    items: [
                                        {
                                            type: 'action',
                                            action: {
                                                type: 'postback',
                                                label: 'ยืนยันนัด',
                                                data: `appointment:confirm:${a.appointment_id}`,
                                                displayText: 'ยืนยันการนัดหมาย',
                                            },
                                        },
                                        {
                                            type: 'action',
                                            action: {
                                                type: 'uri',
                                                label: 'เลื่อนนัด',
                                                uri: appointmentLink('reschedule'),
                                            },
                                        },
                                        {
                                            type: 'action',
                                            action: {
                                                type: 'uri',
                                                label: 'ยกเลิกนัด',
                                                uri: appointmentLink('cancel'),
                                            },
                                        },
                                    ],
                                },
                            },
                        ],
                        retry_key: crypto.randomUUID(),
                    }),
                ]);
            }
            if (['done', 'cancelled'].includes(b.status))
                await model.updateIssueAppointmentsForUpdateIssue2(db, [
                    b.status === 'done' ? 'ปิดงานซ่อม' : b.reason,
                    issue.issue_id,
                ]);
            await audit(db, context, 'issue.update', 'issues', issue.issue_id, b, b.reason);
        });
        return reply(
            {
                message:
                    b.status === 'done'
                        ? 'แจ้งซ่อมเสร็จแล้ว รอผู้เช่าถ่ายรูปหลังซ่อมและยืนยัน'
                        : 'บันทึกสถานะและนัดหมายแล้ว',
            },
            200,
        );
    }

    async function listIssueRequests(context) {
        return reply(
            {
                requests: (await model.findAuditLogsForListIssueRequests(pool, [context.dormId])).rows,
            },
            200,
        );
    }

    async function reviewCancellationRequest(context) {
        if (!['approve', 'reject'].includes(context.input.decision) || !context.input.reason?.trim())
            throw fail('กรอกผลพิจารณาและเหตุผล');
        await tx(pool, async (db) => {
            const issue = (await model.findIssuesForReviewCancellationRequest(db, [context.params.id]))
                .rows[0];
            if (!issue || !['pending', 'in_progress'].includes(issue.status)) throw fail('รายการสิ้นสุดแล้ว');
            const pending = (
                await model.findAuditLogsForReviewCancellationRequest(db, [issue.issue_id, context.dormId])
            ).rows[0];
            if (pending?.action !== 'issue.cancel_requested') throw fail('ไม่มีคำขอที่รอพิจารณา');
            if (context.input.decision === 'approve') {
                await model.updateIssuesForReviewCancellationRequest(db, [
                    context.input.reason,
                    context.actor.admin_id,
                    issue.issue_id,
                ]);
                await model.updateIssueAppointmentsForReviewCancellationRequest(db, [
                    context.input.reason,
                    issue.issue_id,
                ]);
            }
            await audit(
                db,
                context,
                context.input.decision === 'approve' ? 'issue.cancel_approved' : 'issue.cancel_rejected',
                'issues',
                issue.issue_id,
                {},
                context.input.reason,
            );
        });
        return reply(
            {
                message: 'บันทึกผลพิจารณาแล้ว ผู้เช่าดูผลในหน้า LIFF ได้',
            },
            200,
        );
    }
    async function confirmAppointmentFromLine(dormId, lineUserId, appointmentId) {
        return tx(pool, async (db) => {
            const appointment = (
                await model.findAppointmentForLineConfirm(db, [appointmentId, dormId, lineUserId])
            ).rows[0];
            if (!appointment) return { message: 'ไม่พบรายการนัดหมายของบัญชีนี้' };
            if (appointment.appointment_status === 'confirmed')
                return { message: 'นัดหมายนี้ได้รับการยืนยันแล้ว' };
            if (
                appointment.appointment_status !== 'pending' ||
                ['done', 'cancelled'].includes(appointment.issue_status)
            )
                return { message: 'นัดหมายนี้เปลี่ยนแปลงหรือสิ้นสุดแล้ว กรุณาตรวจสอบใน LIFF' };
            await model.confirmAppointmentForLine(db, [appointment.tenant_id, appointment.appointment_id]);
            await audit(
                db,
                { dormId, lineUserId, auditTenantId: appointment.tenant_id },
                'appointment.confirm',
                'issue_appointments',
                appointment.appointment_id,
                { source: 'line_quick_reply' },
            );
            return { message: 'ยืนยันการนัดหมายแล้ว' };
        });
    }
    return { listIssues, updateIssue, listIssueRequests, reviewCancellationRequest, confirmAppointmentFromLine };
};
