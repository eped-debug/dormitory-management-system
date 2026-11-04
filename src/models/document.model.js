'use strict';
async function insertDormDocumentRequirementsForCreateDocumentRequirement(connection, params = []) {
    return connection.query(
        'WITH dt AS(INSERT INTO document_types(document_name) VALUES($2) ON CONFLICT(document_name) DO UPDATE SET document_name=EXCLUDED.document_name RETURNING document_type_id) INSERT INTO dorm_document_requirements(dorm_id,document_type_id,instructions,is_required,is_active) SELECT $1,document_type_id,$3,$4,true FROM dt ON CONFLICT(dorm_id,document_type_id) DO UPDATE SET instructions=EXCLUDED.instructions,is_required=EXCLUDED.is_required,is_active=true RETURNING *',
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
