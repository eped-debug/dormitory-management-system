'use strict';
async function insertDormDocumentRequirementsForCreateDocumentRequirement(connection, params = []) {
    return connection.query(
        "INSERT INTO dorm_document_requirements(dorm_id,document_name,accepted_file_types,instructions,is_required,is_active) VALUES($1,$2,ARRAY['pdf','jpg','png'],$3,$4,true) ON CONFLICT(dorm_id,document_name) DO UPDATE SET instructions=EXCLUDED.instructions,is_required=EXCLUDED.is_required,is_active=true RETURNING *",
        params,
    );
}

async function updateDormDocumentRequirementsForDisableDocumentRequirement(connection, params = []) {
    return connection.query(
        'UPDATE dorm_document_requirements SET is_active = false WHERE requirement_id = $1',
        params,
    );
}
module.exports = {
    insertDormDocumentRequirementsForCreateDocumentRequirement,
    updateDormDocumentRequirementsForDisableDocumentRequirement,
};
