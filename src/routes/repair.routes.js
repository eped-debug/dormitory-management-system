'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.get('/api/dormitories/:dormId/issues', authMiddleware, controllers.listIssues);
    router.put('/api/issues/:id', authMiddleware, controllers.updateIssue);
    router.get('/api/dormitories/:dormId/issue-requests', authMiddleware, controllers.listIssueRequests);
    router.post(
        '/api/issues/:id/cancel-request-review',
        authMiddleware,
        controllers.reviewCancellationRequest,
    );
    return router;
};
