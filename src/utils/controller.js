'use strict';
function createController(service) {
    return async (req, res, next) => {
        try {
            const context = {
                input: req.body || {},
                params: req.params,
                query: req.query,
                actor: req.user,
                dormId: req.dormId,
                lineUserId: req.lineUserId,
                lineDormId: req.lineDormId,
                headers: req.headers,
                rawBody: req.rawBody,
            };
            const result = await service(context);
            if (!result) throw new Error('Service did not return a response');
            res.status(result.status).json(result.body);
        } catch (error) {
            next(error);
        }
    };
}
module.exports = { createController };
