'use strict';
async function updateRoomTypesForUpdateRoomType(connection, params = []) {
    return connection.query(
        'UPDATE room_types SET type_name=$1,description=$2 WHERE room_type_id=$3',
        params,
    );
}

async function findRoomTypesForListRoomTypes(connection, params = []) {
    return connection.query(
        `
                SELECT 
                    rt.room_type_id, rt.dorm_id, rt.type_name, rt.description, rt.is_active,
                    COALESCE(p.price, 0) as room_rate,
                    p.effective_from
                FROM room_types rt
                LEFT JOIN LATERAL (
                    SELECT price, effective_from FROM room_type_prices
                    WHERE room_type_id = rt.room_type_id AND effective_from <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date
                    ORDER BY effective_from DESC LIMIT 1
                ) p ON true
                WHERE rt.dorm_id = $1 AND rt.is_active = true
                ORDER BY rt.room_type_id ASC
            `,
        params,
    );
}

async function beginTransactionForCreateRoomType(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertRoomTypesForCreateRoomType(connection, params = []) {
    return connection.query(
        `INSERT INTO room_types (dorm_id, type_name, description, is_active)
                     VALUES ($1, $2, $3, true) RETURNING room_type_id`,
        params,
    );
}

async function insertRoomTypePricesForCreateRoomType(connection, params = []) {
    return connection.query(
        `INSERT INTO room_type_prices (room_type_id, price, effective_from, created_by_admin_id)
                     VALUES ($1, $2, $3, $4)`,
        params,
    );
}

async function commitTransactionForCreateRoomType(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForCreateRoomType(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function beginTransactionForChangeRoomTypePrice(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function insertRoomTypePricesForChangeRoomTypePrice(connection, params = []) {
    return connection.query(
        `INSERT INTO room_type_prices (room_type_id, price, effective_from, created_by_admin_id)
                     VALUES ($1, $2, $3, $4)
                     `,
        params,
    );
}

async function commitTransactionForChangeRoomTypePrice(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForChangeRoomTypePrice(connection, params = []) {
    return connection.query('ROLLBACK', params);
}

async function findRoomTypePricesForGetRoomTypePriceHistory(connection, params = []) {
    return connection.query(
        `SELECT rtp.room_type_price_id, rtp.price, rtp.effective_from, rtp.created_at, a.full_name as created_by
                 FROM room_type_prices rtp
                 LEFT JOIN admins a ON rtp.created_by_admin_id = a.admin_id
                 WHERE rtp.room_type_id = $1
                 ORDER BY rtp.effective_from DESC`,
        params,
    );
}

async function updateRoomTypesForDisableRoomType(connection, params = []) {
    return connection.query('UPDATE room_types SET is_active = false WHERE room_type_id = $1', params);
}
module.exports = {
    updateRoomTypesForUpdateRoomType,
    findRoomTypesForListRoomTypes,
    beginTransactionForCreateRoomType,
    insertRoomTypesForCreateRoomType,
    insertRoomTypePricesForCreateRoomType,
    commitTransactionForCreateRoomType,
    rollbackTransactionForCreateRoomType,
    beginTransactionForChangeRoomTypePrice,
    insertRoomTypePricesForChangeRoomTypePrice,
    commitTransactionForChangeRoomTypePrice,
    rollbackTransactionForChangeRoomTypePrice,
    findRoomTypePricesForGetRoomTypePriceHistory,
    updateRoomTypesForDisableRoomType,
};
