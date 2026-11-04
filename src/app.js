'use strict';
const express = require('express');
const cors = require('cors');
const path = require('node:path');
const { PROJECT_ROOT } = require('./config/env');
const { createDatabase } = require('./config/database');
const { ensureUploadDirectories } = require('./utils/uploads');
const { errorHandler } = require('./middlewares/errors');
function createApp() {
    const app = express();
    const database = createDatabase();
    const services = require('./services')(database.pool);
    app.locals.database = database;
    app.locals.pool = database.pool;
    app.locals.services = services;
    app.use(cors());
    app.set('trust proxy', 'loopback');
    app.use(
        express.json({
            limit: '50mb',
            verify: (req, res, buf) => {
                req.rawBody = buf;
            },
        }),
    );
    app.use(express.urlencoded({ extended: true, limit: '50mb' }));
    ensureUploadDirectories();
    app.use(express.static(path.join(PROJECT_ROOT, 'public')));
    app.use('/api', require('./middlewares/database-ready')(database));
    app.use('/api', require('./middlewares/normalize-month')({}));
    app.use('/api', require('./middlewares/authorize-dorm')({ pool: database.pool }));
    app.use('/api/liff', require('./middlewares/liff-auth')({ pool: database.pool }));
    app.use(require('./routes')(services));
    app.use('/api', (req, res) => res.status(404).json({ error: 'ไม่พบ API นี้' }));
    app.get('*', (req, res) =>
        res.sendFile(
            path.join(PROJECT_ROOT, 'public', req.path.startsWith('/liff') ? 'liff-app.html' : 'index.html'),
        ),
    );
    app.use(errorHandler);
    return app;
}
module.exports = { createApp };
