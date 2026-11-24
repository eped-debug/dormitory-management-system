'use strict';
module.exports = (services) => {
    const router = require('express').Router();
    router.use(require('./rich-menu.routes')(services.richMenus));
    router.use(require('./activity.routes')(services.activity));
    router.use(
        require('./staff-registration.routes')(
            require('../controllers/staff-registration.controller')(services.staffRegistration),
        ),
    );
    router.use(
        require('./line-connection.routes')(
            require('../controllers/line-connection.controller')(services.lineConnection),
        ),
    );
    router.use(require('./health.routes')(require('../controllers/health.controller')(services['health'])));
    router.use(require('./liff.routes')(require('../controllers/liff.controller')(services['liff'])));
    router.use(require('./tenant.routes')(require('../controllers/tenant.controller')(services['tenant'])));
    router.use(
        require('./settings.routes')(require('../controllers/settings.controller')(services['settings'])),
    );
    router.use(require('./line.routes')(require('../controllers/line.controller')(services['line'])));
    router.use(
        require('./billing.routes')(require('../controllers/billing.controller')(services['billing'])),
    );
    router.use(
        require('./payment.routes')(require('../controllers/payment.controller')(services['payment'])),
    );
    router.use(require('./staff.routes')(require('../controllers/staff.controller')(services['staff'])));
    router.use(require('./auth.routes')(require('../controllers/auth.controller')(services['auth'])));
    router.use(require('./dorm.routes')(require('../controllers/dorm.controller')(services['dorm'])));
    router.use(require('./repair.routes')(require('../controllers/repair.controller')(services['repair'])));
    router.use(require('./meter.routes')(require('../controllers/meter.controller')(services['meter'])));
    router.use(
        require('./room-type.routes')(require('../controllers/room-type.controller')(services['room-type'])),
    );
    router.use(require('./charge.routes')(require('../controllers/charge.controller')(services['charge'])));
    router.use(
        require('./document.routes')(require('../controllers/document.controller')(services['document'])),
    );
    router.use(require('./room.routes')(require('../controllers/room.controller')(services['room'])));
    router.use(
        require('./dashboard.routes')(require('../controllers/dashboard.controller')(services['dashboard'])),
    );
    return router;
};
