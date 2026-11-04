'use strict';
const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth');
module.exports = (controllers) => {
    const router = Router();
    router.post(
        '/api/dormitories/:dormId/document-requirements',
        authMiddleware,
        controllers.createDocumentRequirement,
    );
    router.delete('/api/document-requirements/:id', authMiddleware, controllers.disableDocumentRequirement);
    return router;
};
