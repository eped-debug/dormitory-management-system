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
            if (result.status >= 200 && result.status < 300 && !result.body?.error) {
                const services = req.app?.locals?.services;
                try {
                    await services?.activity?.record(context, req.method, req.path, result);
                } catch (error) {
                    console.error('Activity history write failed:', error.message);
                }
                try {
                    await services?.richMenus?.onMutation(context, req.method, req.path);
                } catch (error) {
                    console.error('Rich menu update deferred:', error.message);
                }
            }
            res.status(result.status).json(result.body);
        } catch (error) {
            next(error);
        }
    };
}
module.exports = { createController };
