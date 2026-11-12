'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post('/api/invoices/:id/cancel', authMiddleware, controllers.cancelInvoice);
    router.put('/api/invoices/:id/remarks', authMiddleware, controllers.updateInvoiceRemarks);
    router.post('/api/invoices/:id/send-line', authMiddleware, controllers.sendInvoice);
    router.post(
        '/api/dormitories/:dormId/invoices/send-all-line',
        authMiddleware,
        controllers.sendAllInvoices,
    );
    router.post('/api/dormitories/:dormId/penalty-policies', authMiddleware, controllers.createPenaltyPolicy);
    router.get('/api/dormitories/:dormId/penalty-policies', authMiddleware, controllers.listPenaltyPolicies);
    router.get('/api/dormitories/:dormId/invoices', authMiddleware, controllers.listInvoices);
    router.get('/api/invoices/:id', authMiddleware, controllers.getInvoice);
    router.post('/api/dormitories/:dormId/invoices/generate', authMiddleware, controllers.generateInvoices);
    router.post('/api/invoices/:id/save-image', authMiddleware, controllers.saveInvoiceImage);
    return router;
};
