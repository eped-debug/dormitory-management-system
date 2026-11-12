'use strict';
const { fail } = require('../utils/errors');
const clean = (v) =>
    String(v || '')
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim();
async function save(db, roomId, items) {
    const room = (await db.query('SELECT dorm_id FROM rooms WHERE room_id=$1 FOR UPDATE', [roomId])).rows[0];
    if (!room) throw fail('ไม่พบห้องพัก', 404);
    const existing = (await db.query('SELECT * FROM room_equipment WHERE room_id=$1 FOR UPDATE', [roomId]))
        .rows;
    const seen = new Set(),
        kept = [];
    for (const item of items) {
        if (!item || !['object', 'string'].includes(typeof item) || Array.isArray(item))
            throw fail('รายการอุปกรณ์ไม่ถูกต้อง');
        const x = typeof item === 'string' ? { name: item } : item;
        const name = clean(x.name || x.equipment_name),
            category = clean(x.category_name);
        if (!name) throw fail('กรุณาระบุชื่ออุปกรณ์');
        if (name.length > 150 || category.length > 100) throw fail('ชื่ออุปกรณ์หรือหมวดยาวเกินกำหนด');
        const key = category + '|' + name;
        if (seen.has(key)) throw fail('อุปกรณ์ซ้ำในหมวดเดียวกัน');
        seen.add(key);
        const quantity = Number(x.quantity ?? 1);
        if (!Number.isInteger(quantity) || quantity < 1)
            throw fail('จำนวนอุปกรณ์ต้องเป็นจำนวนเต็มมากกว่าศูนย์');
        const old =
            x.equipment_id || x.room_equipment_id
                ? existing.find((e) => Number(x.equipment_id || x.room_equipment_id) === e.room_equipment_id)
                : existing.find(
                      (e) => clean(e.equipment_name) === name && clean(e.category_name) === category,
                  );
        if ((x.equipment_id || x.room_equipment_id) && !old) throw fail('อุปกรณ์ไม่ตรงกับห้องนี้');
        if (clean(x.brand).length > 100 || clean(x.model).length > 100)
            throw fail('ยี่ห้อและรุ่นไม่เกิน 100 ตัวอักษร');
        const values = [
            category || null,
            name,
            quantity,
            clean(x.brand) || null,
            clean(x.model) || null,
            clean(x.details) || null,
            x.is_repairable !== false,
        ];
        if (old) {
            await db.query(
                'UPDATE room_equipment SET category_name=$1,equipment_name=$2,quantity=$3,brand=$4,model=$5,details=$6,is_repairable=$7,is_active=true WHERE room_equipment_id=$8',
                [...values, old.room_equipment_id],
            );
            kept.push(old.room_equipment_id);
        } else {
            const r = await db.query(
                'INSERT INTO room_equipment(dorm_id,room_id,category_name,equipment_name,quantity,brand,model,details,is_repairable) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING room_equipment_id',
                [room.dorm_id, roomId, ...values],
            );
            kept.push(r.rows[0].room_equipment_id);
        }
    }
    await db.query(
        'UPDATE room_equipment SET is_active=false WHERE room_id=$1 AND NOT(room_equipment_id=ANY($2::int[]))',
        [roomId, kept],
    );
}
async function listOptions(db, dormId) {
    return db.query(
        `SELECT DISTINCT category_name,equipment_name AS name FROM room_equipment
        WHERE dorm_id=$1 AND category_name IS NOT NULL ORDER BY category_name,equipment_name`,
        [dormId],
    );
}
module.exports = { save, listOptions };
