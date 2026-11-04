'use strict';
module.exports = (database) => (req, res, next) => {
    if (!database.available)
        return res.status(503).json({ error: database.error || 'กำลังเชื่อมต่อฐานข้อมูล' });
    next();
};
