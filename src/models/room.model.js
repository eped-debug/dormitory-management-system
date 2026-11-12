'use strict';
async function findRoomsForListRooms(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    r.room_id, r.dorm_id, r.room_number, r.floor, r.status,
                    (SELECT default_water_billing FROM dorm_settings WHERE dorm_id=r.dorm_id) AS water_billing_type, r.initial_water_value, r.initial_electric_value,
                    rt.type_name as room_type_name, rt.room_type_id,
                    COALESCE(rtp.price, 0) as room_rate,
                    (SELECT price FROM room_type_prices WHERE room_type_id=r.room_type_id AND effective_from<=sty.started_at ORDER BY effective_from DESC LIMIT 1) AS tenant_rent_amount,
                    t.tenant_id, t.full_name as tenant_name, t.phone as tenant_phone,
                    sty.tenancy_id, sty.started_at,
                    COALESCE(eq.equipment_list, '[]'::json) as equipment
                FROM rooms r
                LEFT JOIN room_types rt ON r.room_type_id = rt.room_type_id
                LEFT JOIN LATERAL (
                    SELECT price FROM room_type_prices
                    WHERE room_type_id = rt.room_type_id AND effective_from <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date
                    ORDER BY effective_from DESC LIMIT 1
                ) rtp ON true
                LEFT JOIN tenancies sty ON r.room_id = sty.room_id AND sty.ended_at IS NULL
                LEFT JOIN tenants t ON sty.tenant_id = t.tenant_id
                LEFT JOIN LATERAL (
                    SELECT json_agg(json_build_object(
                        'equipment_id', room_equipment_id,
                        'name', equipment_name,
                        'quantity', quantity,
                        'condition', condition,'category_name',category_name,'brand',brand,'model',model,'details',details,'is_repairable',is_repairable
                    )) as equipment_list
                    FROM room_equipment
                    WHERE room_id = r.room_id AND is_active
                ) eq ON true
                WHERE r.dorm_id = $1
                ORDER BY r.floor ASC, r.room_number ASC
            `,
        params,
    );
}

async function findRoomsForCreateRoom(connection, params = []) {
    return connection.query('SELECT COUNT(*) FROM rooms WHERE dorm_id = $1', params);
}

async function findRoomsForCreateRoom2(connection, params = []) {
    return connection.query('SELECT room_id FROM rooms WHERE dorm_id = $1 AND room_number = $2', params);
}

async function beginTransactionForCreateRoom(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertRoomsForCreateRoom(connection, params = []) {
    return connection.query(
        `INSERT INTO rooms (dorm_id, room_number, floor, room_type_id, initial_water_value, initial_water_at, initial_electric_value, initial_electric_at, status)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $6, 'vacant') RETURNING room_id`,
        params,
    );
}

async function insertRoomEquipmentForCreateRoom(connection, params = []) {
    return connection.query(
        'INSERT INTO room_equipment(dorm_id,room_id,equipment_name,quantity) VALUES((SELECT dorm_id FROM rooms WHERE room_id=$1),$1,$2,1)',
        params,
    );
}

async function commitTransactionForCreateRoom(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForCreateRoom(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findRoomsForCreateRoomBatch(connection, params = []) {
    return connection.query('SELECT COUNT(*) FROM rooms WHERE dorm_id = $1', params);
}

async function beginTransactionForCreateRoomBatch(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function findRoomsForCreateRoomBatch2(connection, params = []) {
    return connection.query('SELECT room_id FROM rooms WHERE dorm_id = $1 AND room_number = $2', params);
}

async function insertRoomsForCreateRoomBatch(connection, params = []) {
    return connection.query(
        `INSERT INTO rooms (dorm_id, room_number, floor, room_type_id, initial_water_value, initial_water_at, initial_electric_value, initial_electric_at, status)
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $6, 'vacant') RETURNING room_id`,
        params,
    );
}

async function insertRoomEquipmentForCreateRoomBatch(connection, params = []) {
    return connection.query(
        'INSERT INTO room_equipment(dorm_id,room_id,equipment_name,quantity) VALUES((SELECT dorm_id FROM rooms WHERE room_id=$1),$1,$2,1)',
        params,
    );
}

async function commitTransactionForCreateRoomBatch(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForCreateRoomBatch(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function beginTransactionForUpdateRoom(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function updateRoomsForUpdateRoom(connection, params = []) {
    return connection.query(
        `UPDATE rooms 
                     SET room_number = COALESCE($1, room_number),
                         floor = COALESCE($2, floor),
                         room_type_id = COALESCE($3, room_type_id),
                         status = COALESCE($4, status),
                         updated_at = CURRENT_TIMESTAMP
                     WHERE room_id = $5`,
        params,
    );
}

async function deleteRoomEquipmentForUpdateRoom(connection, params = []) {
    return connection.query('DELETE FROM room_equipment WHERE room_id = $1', params);
}

async function insertRoomEquipmentForUpdateRoom(connection, params = []) {
    return connection.query(
        `INSERT INTO room_equipment (dorm_id,room_id,equipment_name,quantity,condition) VALUES ((SELECT dorm_id FROM rooms WHERE room_id=$1),$1,$2,1,'normal')`,
        params,
    );
}

async function commitTransactionForUpdateRoom(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForUpdateRoom(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findRoomsForRemoveRoom(connection, params = []) {
    return connection.query('SELECT status FROM rooms WHERE room_id = $1', params);
}

async function deleteRoomEquipmentForRemoveRoom(connection, params = []) {
    return connection.query('DELETE FROM room_equipment WHERE room_id = $1', params);
}

async function deleteRoomsForRemoveRoom(connection, params = []) {
    return connection.query('DELETE FROM rooms WHERE room_id = $1', params);
}
module.exports = {
    findRoomsForListRooms,
    findRoomsForCreateRoom,
    findRoomsForCreateRoom2,
    beginTransactionForCreateRoom,
    insertRoomsForCreateRoom,
    insertRoomEquipmentForCreateRoom,
    commitTransactionForCreateRoom,
    rollbackTransactionForCreateRoom,
    findRoomsForCreateRoomBatch,
    beginTransactionForCreateRoomBatch,
    findRoomsForCreateRoomBatch2,
    insertRoomsForCreateRoomBatch,
    insertRoomEquipmentForCreateRoomBatch,
    commitTransactionForCreateRoomBatch,
    rollbackTransactionForCreateRoomBatch,
    beginTransactionForUpdateRoom,
    updateRoomsForUpdateRoom,
    deleteRoomEquipmentForUpdateRoom,
    insertRoomEquipmentForUpdateRoom,
    commitTransactionForUpdateRoom,
    rollbackTransactionForUpdateRoom,
    findRoomsForRemoveRoom,
    deleteRoomEquipmentForRemoveRoom,
    deleteRoomsForRemoveRoom,
};

module.exports.updateInitialReadings = async (db, id, water, electric) => {
    const room = await db.query('SELECT room_id FROM rooms WHERE room_id=$1 FOR UPDATE', [id]);
    if (!room.rowCount) throw new Error('ไม่พบห้องพัก');
    const used = await db.query('SELECT 1 FROM meter_readings WHERE room_id=$1 LIMIT 1', [id]);
    if (used.rowCount)
        throw Object.assign(new Error('ห้องนี้มีประวัติมิเตอร์แล้ว ไม่สามารถเปลี่ยนค่าเริ่มต้นได้'), {
            status: 409,
        });
    return db.query(
        'UPDATE rooms SET initial_water_value=COALESCE($2,initial_water_value),initial_electric_value=COALESCE($3,initial_electric_value) WHERE room_id=$1',
        [id, water, electric],
    );
};
