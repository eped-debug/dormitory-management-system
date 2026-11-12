'use strict';
const { Router } = require('express');

module.exports = (controllers) => {
    const router = Router();
    router.post('/api/liff/invoices/:id/dispute', controllers.disputeInvoice);
    router.post('/api/liff/issues/:id/complete', controllers.completeRepair);
    router.get('/api/liff/dorm-info/:dormId', controllers.getPublicDorm);
    router.get('/api/liff/check-registered', controllers.getTenantPortal);
    router.post('/api/liff/register', controllers.registerTenant);
    router.post('/api/liff/documents/resubmit', controllers.resubmitDocument);
    router.post('/api/liff/registrations/cancel', controllers.cancelRegistration);
    router.post('/api/liff/issues/:id/appointment-response', controllers.respondToAppointment);
    router.post('/api/liff/issues/:id/cancel-request', controllers.requestIssueCancellation);
    router.post('/api/liff/meters/submit', controllers.submitMeter);
    router.post('/api/liff/payments/submit', controllers.submitPaymentProof);
    router.post('/api/liff/issues/submit', controllers.submitIssue);
    return router;
};
