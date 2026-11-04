'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/registrations/:id/reject', authMiddleware, controllers.returnRegistrationDocuments);
    router.post('/api/tenancies/:id/move', authMiddleware, controllers.moveTenant);
    router.put('/api/dormitories/:dormId/tenants/:tenantId', authMiddleware, controllers.updateTenant);
    router.get('/api/dormitories/:dormId/tenants', authMiddleware, controllers.listTenants);
    router.get('/api/dormitories/:dormId/registrations', authMiddleware, controllers.listRegistrations);
    router.post('/api/registrations/:id/approve', authMiddleware, controllers.approveRegistration);
    router.post('/api/tenancies/:id/checkout', authMiddleware, controllers.checkoutTenant);
    return router;
};
