'use strict';
async function insertDormChargeTypesForCreateChargeType(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_types(dorm_id,charge_name,charge_code,calculation_method) VALUES($1,$2,$3,'flat_monthly') RETURNING charge_type_id`,
        params,
    );
}

async function insertDormChargePricesForCreateChargeType(connection, params = []) {
    return connection.query(
        'INSERT INTO dorm_charge_prices(charge_type_id,amount,effective_from,created_by_admin_id) VALUES($1,$2,$3,$4)',
        params,
    );
}

async function beginTransactionForUpdateCommonRates(connection, params = []) {
    return connection.query('BEGIN', params);
}

async function findDormChargeTypesForUpdateCommonRates(connection, params = []) {
    return connection.query(
        "SELECT charge_type_id FROM dorm_charge_types WHERE dorm_id = $1 AND charge_code = 'electric'",
        params,
    );
}

async function insertDormChargePricesForUpdateCommonRates(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                             VALUES ($1, $2, $3, $4)
                             ON CONFLICT (charge_type_id, effective_from) DO UPDATE SET amount = EXCLUDED.amount`,
        params,
    );
}

async function findDormChargeTypesForUpdateCommonRates2(connection, params = []) {
    return connection.query(
        "SELECT charge_type_id FROM dorm_charge_types WHERE dorm_id = $1 AND charge_code = 'water_metered'",
        params,
    );
}

async function insertDormChargePricesForUpdateCommonRates2(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                             VALUES ($1, $2, $3, $4)
                             ON CONFLICT (charge_type_id, effective_from) DO UPDATE SET amount = EXCLUDED.amount`,
        params,
    );
}

async function findDormChargeTypesForUpdateCommonRates3(connection, params = []) {
    return connection.query(
        "SELECT charge_type_id FROM dorm_charge_types WHERE dorm_id = $1 AND charge_code = 'common_fee'",
        params,
    );
}

async function insertDormChargePricesForUpdateCommonRates3(connection, params = []) {
    return connection.query(
        `INSERT INTO dorm_charge_prices (charge_type_id, amount, effective_from, created_by_admin_id)
                             VALUES ($1, $2, $3, $4)
                             ON CONFLICT (charge_type_id, effective_from) DO UPDATE SET amount = EXCLUDED.amount`,
        params,
    );
}

async function commitTransactionForUpdateCommonRates(connection, params = []) {
    return connection.query('COMMIT', params);
}

async function rollbackTransactionForUpdateCommonRates(connection, params = []) {
    return connection.query('ROLLBACK', params);
}
module.exports = {
    insertDormChargeTypesForCreateChargeType,
    insertDormChargePricesForCreateChargeType,
    beginTransactionForUpdateCommonRates,
    findDormChargeTypesForUpdateCommonRates,
    insertDormChargePricesForUpdateCommonRates,
    findDormChargeTypesForUpdateCommonRates2,
    insertDormChargePricesForUpdateCommonRates2,
    findDormChargeTypesForUpdateCommonRates3,
    insertDormChargePricesForUpdateCommonRates3,
    commitTransactionForUpdateCommonRates,
    rollbackTransactionForUpdateCommonRates,
};
