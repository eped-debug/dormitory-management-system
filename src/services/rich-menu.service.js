'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const axios = require('axios');
const { loadImage } = require('@napi-rs/canvas');
const model = require('../models/rich-menu.model');
const connection = require('../models/line-connection.model');
const platform = require('./line-platform.service');
const tx = require('../models/transaction');
const { audit } = require('./audit.service');
const { publicUrl } = require('../config/line');
const { PROJECT_ROOT } = require('../config/env');
const { fail } = require('../utils/errors');
const { reply } = require('../utils/response');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const system = (dormId) => ({ dormId, system: true });
const area = (x, y, width, height, action) => ({ bounds: { x, y, width, height }, action });
function menu(kind, dorm, config) {
    const liff = 'https://liff.line.me/' + config.liff_id + '?dorm_id=' + dorm;
    const uri = (label, url) => ({ type: 'uri', label, uri: url });
    let areas;
    if (kind === 'member') {
        const names = [
            'ติดต่อเจ้าหน้าที่',
            'แจ้งซ่อม',
            'ชำระเงิน',
            'แจ้งมิเตอร์',
            'สถิติน้ำและไฟฟ้า',
            'ข้อมูลผู้ใช้',
        ];
        const tabs = ['', 'repairs', 'payment', 'meter', 'dashboard', 'profile'];
        const columns = [0, 834, 1667, 2500];
        areas = names.map((label, i) =>
            area(
                columns[i % 3],
                i < 3 ? 0 : 843,
                columns[(i % 3) + 1] - columns[i % 3],
                843,
                i === 0
                    ? { type: 'message', label, text: 'ติดต่อเจ้าหน้าที่' }
                    : uri(label, liff + '&tab=' + tabs[i]),
            ),
        );
    } else
        areas = [
            area(
                0,
                0,
                2500,
                1686,
                uri(
                    kind === 'guest' ? 'ลงทะเบียน' : 'เข้าสู่ระบบ',
                    kind === 'guest' ? liff : publicUrl() + '/?dorm_id=' + dorm,
                ),
            ),
        ];
    return {
        size: { width: 2500, height: 1686 },
        selected: true,
        name: 'DormDesk ' + dorm + ' ' + kind,
        chatBarText: 'เมนูบริการ',
        areas,
    };
}
module.exports = function (ctx) {
    const { pool } = ctx;
    async function current(db, dorm) {
        const c = await connection.get(db, dorm);
        if (!c?.config || !(await connection.ready(db, dorm, c, publicUrl())))
            throw fail('เชื่อมต่อ OA ตรวจ Webhook และทดสอบบัญชีให้ผ่านก่อน', 409);
        return c;
    }
    async function requireOwner(context) {
        const row = (
            await pool.query(
                "SELECT d.owner_admin_id FROM dorms d JOIN admins a ON a.admin_id=d.owner_admin_id WHERE d.dorm_id=$1 AND a.is_active AND a.role='owner'",
                [context.dormId],
            )
        ).rows[0];
        if (!context.actor || row?.owner_admin_id !== context.actor.admin_id)
            throw fail('เฉพาะเจ้าของหอพัก', 403);
    }
    async function installation(db, dorm, kind, c) {
        const state = await model.event(db, dorm, 'line.richmenu.install.' + kind);
        return state?.revision === c.config.revision && state.origin === publicUrl() ? state : null;
    }
    async function status(context) {
        await requireOwner(context);
        const c = await connection.get(pool, context.dormId);
        const ready = !!c?.config && (await connection.ready(pool, context.dormId, c, publicUrl()));
        return reply(
            {
                ready,
                tenants: ready ? await installation(pool, context.dormId, 'tenants', c) : null,
                team: ready ? await installation(pool, context.dormId, 'team', c) : null,
            },
            200,
        );
    }
    async function install(context) {
        await requireOwner(context);
        const kind = context.input.kind;
        if (!['tenants', 'team'].includes(kind)) throw fail('เลือกติดตั้งเมนูผู้เช่าหรือเจ้าหน้าที่/เจ้าของ');
        await tx(pool, async (db) => {
            await model.lock(db, context.dormId);
            const c = await current(db, context.dormId);
            const kinds = kind === 'tenants' ? ['guest', 'member'] : ['owner'];
            const images = {};
            for (const k of kinds) {
                const bytes = fs.readFileSync(path.join(PROJECT_ROOT, 'public/images/rich-menu', k + '.png'));
                const image = await loadImage(bytes);
                if (image.width !== 2500 || image.height !== 1686 || bytes.length > 1024 * 1024)
                    throw fail('รูป ' + k + '.png ต้องมีขนาด 2500×1686 และไม่เกิน 1 MB');
                images[k] = bytes;
            }
            const fingerprint = hash(
                JSON.stringify(kinds.map((k) => [menu(k, context.dormId, c.config), hash(images[k])])),
            );
            const old = await installation(db, context.dormId, kind, c);
            const token = await platform.messagingToken(db, context.dormId);
            const ids = {};
            const created = [];
            try {
                for (const k of kinds) {
                    let id = old?.fingerprint === fingerprint ? old.ids[k] : null;
                    if (id) {
                        try {
                            await axios.get(
                                'https://api.line.me/v2/bot/richmenu/' + id,
                                platform.options(token),
                            );
                        } catch (error) {
                            if (error.response?.status === 404) id = null;
                            else throw error;
                        }
                    }
                    if (!id) {
                        id = (
                            await axios.post(
                                'https://api.line.me/v2/bot/richmenu',
                                menu(k, context.dormId, c.config),
                                platform.options(token),
                            )
                        ).data.richMenuId;
                        if (!/^richmenu-[a-zA-Z0-9]+$/.test(id || ''))
                            throw Error('Invalid rich menu response');
                        created.push(id);
                        await axios.post(
                            'https://api-data.line.me/v2/bot/richmenu/' + id + '/content',
                            images[k],
                            {
                                ...platform.options(token),
                                headers: { ...platform.options(token).headers, 'Content-Type': 'image/png' },
                            },
                        );
                    }
                    ids[k] = id;
                }
                // Only guest becomes default. Owner is always assigned per account.
                if (kind === 'tenants')
                    await axios.post(
                        'https://api.line.me/v2/bot/user/all/richmenu/' + ids.guest,
                        {},
                        platform.options(token),
                    );
                await audit(db, context, 'line.richmenu.install.' + kind, 'dorms', context.dormId, {
                    revision: c.config.revision,
                    origin: publicUrl(),
                    ids,
                    fingerprint,
                    installed_at: new Date().toISOString(),
                });
            } catch (error) {
                for (const id of created) {
                    try {
                        await axios.delete(
                            'https://api.line.me/v2/bot/richmenu/' + id,
                            platform.options(token),
                        );
                    } catch {
                        /* Keep original failure. */
                    }
                }
                throw fail(
                    'ติดตั้ง Rich Menu ไม่สำเร็จ กรุณาลองใหม่ (' + (error.response?.status || 'LINE') + ')',
                    502,
                );
            }
        });
        const result = await syncAll(context.dormId);
        return reply(
            {
                message: result.pending
                    ? 'ติดตั้งเมนูแล้ว บางบัญชีรอเชื่อมต่อ LINE อีกครั้ง'
                    : 'ติดตั้ง Rich Menu และปรับเมนูตามสถานะแล้ว',
                ...result,
            },
            200,
        );
    }
    async function desired(db, dorm, user, c) {
        const members = await model.bindings(db, dorm);
        for (const row of members)
            if (
                row.new_data.active &&
                row.new_data.user_id === user &&
                row.new_data.revision === c.config.revision &&
                (await model.eligibleAdmin(db, dorm, row.admin_id))
            ) {
                const team = await installation(db, dorm, 'team', c);
                if (team) return { id: team.ids.owner, kind: 'owner' };
            }
        const tenants = await installation(db, dorm, 'tenants', c);
        if (!tenants) return { id: null, kind: 'none' };
        const kind = (await model.approvedTenant(db, dorm, user)) ? 'member' : 'guest';
        return { id: tenants.ids[kind], kind };
    }
    async function sync(dorm, user, force = false) {
        if (!/^U[0-9a-f]{32}$/.test(user || '')) return { skipped: true };
        return tx(pool, async (db) => {
            await model.lock(db, dorm);
            const c = await connection.get(db, dorm);
            if (!c?.config) return { skipped: true };
            const last = await model.syncState(db, dorm, user);
            const target = await desired(db, dorm, user, c);
            if (
                !force &&
                last?.status === 'sent' &&
                last.id === target.id &&
                last.revision === c.config.revision
            )
                return { sent: true };
            if (target.kind === 'none' && !last?.id) return { skipped: true };
            const attempt = last?.status === 'pending' ? (last.attempt || 0) + 1 : 1;
            try {
                const token = await platform.messagingToken(db, dorm);
                const endpoint = 'https://api.line.me/v2/bot/user/' + user + '/richmenu';
                if (target.id) await axios.post(endpoint + '/' + target.id, {}, platform.options(token));
                else {
                    try {
                        await axios.delete(endpoint, platform.options(token));
                    } catch (error) {
                        if (error.response?.status !== 404) throw error;
                    }
                }
                await audit(db, system(dorm), 'line.richmenu.sync', 'dorms', dorm, {
                    user_id: user,
                    ...target,
                    status: 'sent',
                    revision: c.config.revision,
                    attempt: 0,
                });
                return { sent: true, kind: target.kind };
            } catch (error) {
                await audit(db, system(dorm), 'line.richmenu.sync', 'dorms', dorm, {
                    user_id: user,
                    ...target,
                    status: 'pending',
                    revision: c.config.revision,
                    attempt,
                    retry_at: new Date(Date.now() + Math.min(attempt * attempt, 30) * 60000).toISOString(),
                    error: 'LINE ' + (error.response?.status || 'unavailable'),
                });
                return { sent: false, pending: true };
            }
        });
    }
    async function safeSync(dorm, user, force = false) {
        try {
            return await sync(Number(dorm), user, force);
        } catch (error) {
            console.error('Rich menu sync deferred:', error.message);
            return { pending: true };
        }
    }
    async function syncAll(dorm) {
        let pending = 0;
        for (const user of await model.users(pool, dorm)) if ((await safeSync(dorm, user)).pending) pending++;
        return { pending };
    }
    async function me(context) {
        if (!(await model.eligibleAdmin(pool, context.dormId, context.actor.admin_id)))
            throw fail('ไม่มีสิทธิ์ในหอพักนี้', 403);
        const c = await connection.get(pool, context.dormId);
        const link = await model.binding(pool, context.dormId, context.actor.admin_id);
        const feedback = await model.linkFeedback(pool, context.dormId, context.actor.admin_id);
        const bound = !!(link?.active && link.revision === c?.config?.revision);
        const last = bound ? await model.syncState(pool, context.dormId, link.user_id) : null;
        const team = c?.config ? await installation(pool, context.dormId, 'team', c) : null;
        return reply(
            {
                bound,
                binding_error:
                    feedback?.action === 'line.richmenu.link.error' ? feedback.new_data.message : null,
                menu_ready: !!team,
                applied: !!(
                    bound &&
                    team &&
                    last?.status === 'sent' &&
                    last.kind === 'owner' &&
                    last.id === team.ids.owner
                ),
                basic_id: c?.config?.bot.basic_id || '',
                linked_at: bound ? link.linked_at : null,
            },
            200,
        );
    }
    async function challenge(context) {
        await current(pool, context.dormId);
        if (!(await model.eligibleAdmin(pool, context.dormId, context.actor.admin_id)))
            throw fail('ไม่มีสิทธิ์ในหอพักนี้', 403);
        const code = crypto.randomBytes(24).toString('hex');
        await audit(pool, context, 'line.richmenu.challenge', 'admins', context.actor.admin_id, {
            hash: hash(code),
            expires_at: Date.now() + 10 * 60000,
        });
        return reply({ message: 'DORM-LINK ' + code, expires_in: 600 }, 200);
    }
    async function bindFromChat(dorm, user, text) {
        const match = /^DORM-LINK ([a-f0-9]{48})$/.exec((text || '').trim());
        if (!match) return false;
        await tx(pool, async (db) => {
            await model.lock(db, dorm);
            const row = await model.challenge(db, dorm, hash(match[1]));
            if (!row) return;
            const denied = async (message) =>
                audit(db, system(dorm), 'line.richmenu.link.error', 'admins', row.target_id, { message });
            if (row.new_data.expires_at < Date.now()) {
                await denied('รหัสหมดอายุ กรุณาสร้างรหัสใหม่บนเว็บ');
                return;
            }
            const latest = (
                await db.query(
                    `SELECT audit_log_id FROM audit_logs WHERE dorm_id=$1 AND action='line.richmenu.challenge'
                AND target_id=$2 ORDER BY audit_log_id DESC LIMIT 1`,
                    [dorm, row.target_id],
                )
            ).rows[0];
            if (latest?.audit_log_id !== row.audit_log_id) return;
            if (
                (
                    await db.query(
                        `SELECT 1 FROM audit_logs WHERE dorm_id=$1 AND action='line.richmenu.challenge.used'
                AND new_data->>'challenge_id'=$2`,
                        [dorm, String(row.audit_log_id)],
                    )
                ).rowCount
            )
                return;
            if (!(await model.eligibleAdmin(db, dorm, row.target_id))) return;
            if (await model.approvedTenant(db, dorm, user)) {
                await denied(
                    'LINE นี้เป็นผู้เช่าที่กำลังเข้าพัก กรุณาใช้ LINE ของเจ้าของหรือเจ้าหน้าที่แยกต่างหาก',
                );
                return;
            }
            const c = await current(db, dorm);
            for (const b of await model.bindings(db, dorm))
                if (
                    b.admin_id !== row.target_id &&
                    b.new_data.active &&
                    b.new_data.user_id === user &&
                    b.new_data.revision === c.config.revision
                ) {
                    await denied('LINE นี้ผูกกับบัญชีผู้ใช้อื่นในหอพักแล้ว');
                    return;
                }
            const old = await model.binding(db, dorm, row.target_id);
            if (old?.active && old.user_id !== user) {
                await denied('ยกเลิกการผูก LINE เดิมบนเว็บก่อนเปลี่ยนบัญชี');
                return;
            }
            await audit(db, system(dorm), 'line.richmenu.challenge.used', 'admins', row.target_id, {
                challenge_id: row.audit_log_id,
            });
            await audit(db, system(dorm), 'line.richmenu.binding', 'admins', row.target_id, {
                active: true,
                user_id: user,
                revision: c.config.revision,
                linked_at: new Date().toISOString(),
            });
        });
        return true;
    }
    async function unlink(context) {
        let link;
        await tx(pool, async (db) => {
            await model.lock(db, context.dormId);
            link = await model.binding(db, context.dormId, context.actor.admin_id);
            await audit(db, context, 'line.richmenu.binding', 'admins', context.actor.admin_id, {
                ...link,
                active: false,
            });
            await audit(db, context, 'line.richmenu.challenge', 'admins', context.actor.admin_id, {
                hash: 'revoked',
                expires_at: 0,
            });
        });
        if (link?.user_id) await safeSync(context.dormId, link.user_id, true);
        return reply({ message: 'ยกเลิกการผูก LINE แล้ว' }, 200);
    }
    async function onMutation(context, method, url) {
        if (!context.dormId || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return;
        const match = url.match(/\/(registrations|tenancies)\/(\d+)\/(approve|checkout)/);
        if (match) {
            const user = await model.tenantUser(pool, match[1], Number(match[2]), context.dormId);
            if (user) await safeSync(context.dormId, user);
        }
        if (/\/staff(?:\/|$)/.test(url) && !/search|password-reset/.test(url)) await syncAll(context.dormId);
    }
    async function tick() {
        for (const row of await model.pending(pool)) await safeSync(row.dorm_id, row.new_data.user_id);
    }
    return { status, install, me, challenge, unlink, bindFromChat, safeSync, syncAll, onMutation, tick };
};
module.exports.menu = menu;
