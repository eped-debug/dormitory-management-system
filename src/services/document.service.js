'use strict';
module.exports = function createDocumentService(ctx) {
    const { reply } = require('../utils/response');
    const model = require('../models/document.model');
    const { pool } = ctx;
    async function createDocumentRequirement(context) {
        try {
            const dormId = parseInt(context.params.dormId);
            const { document_name, instructions, is_required = true } = context.input;
            if (!document_name)
                return reply(
                    {
                        error: 'กรุณากรอกชื่อเอกสาร',
                    },
                    400,
                );
            {
                const ins = await model.insertDormDocumentRequirementsForCreateDocumentRequirement(pool, [
                    dormId,
                    document_name.trim(),
                    instructions || '',
                    is_required,
                ]);
                return reply(
                    {
                        message: 'เพิ่มรายการเอกสารเรียบร้อย',
                        requirement: ins.rows[0],
                    },
                    200,
                );
            }
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                500,
            );
        }
    }

    async function disableDocumentRequirement(context) {
        try {
            const id = parseInt(context.params.id);
            {
                await model.updateDormDocumentRequirementsForDisableDocumentRequirement(pool, [id]);
            }
            return reply(
                {
                    message: 'ลบรายการเอกสารเรียบร้อยแล้ว',
                },
                200,
            );
        } catch (err) {
            return reply(
                {
                    error: err.message,
                },
                500,
            );
        }
    }
    return { createDocumentRequirement, disableDocumentRequirement };
};
