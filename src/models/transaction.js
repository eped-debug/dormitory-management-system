'use strict';
async function tx(pool, task) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const result = await task(c);
        await c.query('COMMIT');
        return result;
    } catch (e) {
        await c.query('ROLLBACK');
        throw e;
    } finally {
        c.release();
    }
}
module.exports = tx;
