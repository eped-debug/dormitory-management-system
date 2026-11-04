'use strict';
const { createController } = require('../utils/controller');
module.exports = (service) => ({
    listIssues: createController(service.listIssues),
    updateIssue: createController(service.updateIssue),
    listIssueRequests: createController(service.listIssueRequests),
    reviewCancellationRequest: createController(service.reviewCancellationRequest),
});
