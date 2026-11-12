'use strict';
const axios = require('axios');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const { JWT_SECRET } = require('../config/env');
const { lineConfig, publicUrl } = require('../config/line');
const { fail } = require('../utils/errors');
const { reply } = require('../utils/response');
const { menuDefinition, menuImage } = require('../utils/line-menu');
const { audit } = require('./audit.service');
const tx = require('../models/transaction');
const model = require('../models/line-menu.model');
const connection = require('../models/line-connection.model');
const platform = require('./line-platform.service');

module.exports = ({ pool }) => {
    async function ensureMenu(db, dormId, role, permissions) {
        const config = await lineConfig(dormId, db);
        if (!config.ready) throw fail('เชื่อมต่อ OA และ LIFF ให้ครบก่อนติดตั้ง Rich menu');
        const definition = menuDefinition(dormId, config.liff_id, publicUrl(), role, permissions);
        const channel = await connection.get(db, dormId);
        const signature = crypto
            .createHash('sha256')
            .update(channel.channel_id + JSON.stringify(definition))
            .digest('hex');
        const saved = (await model.latest(db, dormId, 'line.menu.created', 'signature', signature)).rows[0];
        const token = await platform.messagingToken(db, dormId);
        if (saved) return { id: saved.new_data.rich_menu_id, token };
        const created = await axios.post(
            'https://api.line.me/v2/bot/richmenu',
            definition,
            platform.options(token),
        );
        const id = created.data.richMenuId;
        if (!id) throw fail('LINE ไม่ส่งรหัส Rich menu กลับมา', 502);
        try {
            await axios.post(
                'https://api-data.line.me/v2/bot/richmenu/' + id + '/content',
                menuImage(definition),
                {
                    ...platform.options(token),
                    headers: { ...platform.options(token).headers, 'Content-Type': 'image/png' },
                },
            );
            await audit(db, { dormId, system: true }, 'line.menu.created', 'dorms', dormId, {
                signature,
                rich_menu_id: id,
                role,
            });
        } catch (error) {
            await axios
                .delete('https://api.line.me/v2/bot/richmenu/' + id, platform.options(token))
                .catch(() => {});
            throw error;
        }
        return { id, token };
    }

    async function install(context) {
        const menu = await tx(pool, async (db) => {
            await connection.lock(db, context.dormId);
            return ensureMenu(db, context.dormId, 'tenant', {});
        });
        // Persist the created menu before binding it so a retry reuses its ID.
        await axios.post(
            'https://api.line.me/v2/bot/user/all/richmenu/' + menu.id,
            {},
            platform.options(menu.token),
        );
        await audit(pool, context, 'line.menu.enabled', 'dorms', context.dormId, { rich_menu_id: menu.id });
        await refreshDorm(context.dormId);
        return reply(
            {
                message:
                    'ตั้งเมนูผู้เช่าเป็นเมนูเริ่มต้นแล้ว เจ้าของและเจ้าหน้าที่กดผูกเมนู LINE ของฉันในบัญชีของตนเอง',
            },
            200,
        );
    }

    async function createLink(context) {
        const config = await lineConfig(context.dormId, pool);
        if (!config.ready) throw fail('เชื่อมต่อ OA และ LIFF ให้ครบก่อน');
        const actor = await model.actor(pool, context.dormId, context.actor.admin_id);
        if (!actor) throw fail('บัญชีไม่มีสิทธิ์ในหอพักนี้แล้ว', 403);
        const proof = jwt.sign(
            {
                purpose: 'line-menu-link',
                dormId: context.dormId,
                adminId: context.actor.admin_id,
                nonce: crypto.randomUUID(),
            },
            JWT_SECRET,
            { expiresIn: '10m' },
        );
        const url = new URL('https://liff.line.me/' + config.liff_id);
        url.searchParams.set('dorm_id', context.dormId);
        url.searchParams.set('menu_link', proof);
        const definition = menuDefinition(
            context.dormId,
            config.liff_id,
            publicUrl(),
            actor.role,
            actor.permissions,
        );
        return reply(
            {
                url: url.href,
                expires_in: 600,
                role: actor.role,
                menu_labels: definition.areas.map((area) => area.action.label),
            },
            200,
        );
    }

    async function syncUser(dormId, userId) {
        const linked = await model.latest(pool, dormId, 'line.menu.account_linked', 'line_user_id', userId);
        if (!linked.rowCount) return;
        const menu = await tx(pool, async (db) => {
            await connection.lock(db, dormId);
            const association = (
                await model.latest(db, dormId, 'line.menu.account_linked', 'line_user_id', userId)
            ).rows[0];
            if (!association) return;
            const actor = await model.actor(db, dormId, association.new_data.admin_id);
            return ensureMenu(db, dormId, actor?.role || 'tenant', actor?.permissions || {});
        });
        if (!menu) return;
        await axios.post(
            'https://api.line.me/v2/bot/user/' + userId + '/richmenu/' + menu.id,
            {},
            platform.options(menu.token),
        );
    }

    async function completeLink(context) {
        let proof;
        try {
            proof = jwt.verify(context.input.proof, JWT_SECRET);
        } catch {
            throw fail('ลิงก์หมดอายุหรือไม่ถูกต้อง กรุณาสร้างลิงก์ใหม่');
        }
        if (proof.purpose !== 'line-menu-link' || proof.dormId !== context.lineDormId)
            throw fail('ลิงก์ไม่ตรงกับหอพัก', 403);
        await tx(pool, async (db) => {
            await connection.lock(db, context.lineDormId);
            if (!(await model.actor(db, proof.dormId, proof.adminId)))
                throw fail('บัญชีไม่มีสิทธิ์ในหอพักนี้แล้ว', 403);
            const used = (
                await model.latest(db, proof.dormId, 'line.menu.account_linked', 'nonce', proof.nonce)
            ).rows[0];
            if (used) {
                if (used.new_data.line_user_id !== context.lineUserId) throw fail('ลิงก์นี้ถูกใช้แล้ว', 409);
                return;
            }
            await audit(
                db,
                { dormId: proof.dormId, system: true },
                'line.menu.account_linked',
                'admins',
                proof.adminId,
                { nonce: proof.nonce, admin_id: proof.adminId, line_user_id: context.lineUserId },
            );
        });
        await syncUser(proof.dormId, context.lineUserId);
        return reply({ message: 'ผูกเมนูตามสิทธิ์บัญชีแล้ว กลับไปเปิดแชต OA ของหอพักเพื่อดูเมนู' }, 200);
    }
    async function refreshDorm(dormId) {
        for (const user of (await model.linkedUsers(pool, dormId)).rows) {
            try {
                await syncUser(dormId, user.user_id);
            } catch (error) {
                console.error('Rich menu update:', error.message);
            }
        }
    }
    return { install, createLink, completeLink, syncUser, refreshDorm };
};
