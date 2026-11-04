module.exports = {
    rooms: 'SELECT dorm_id FROM rooms WHERE room_id=$1',
    'room-types': 'SELECT dorm_id FROM room_types WHERE room_type_id=$1',
    registrations: 'SELECT dorm_id FROM tenant_registrations WHERE registration_id=$1',
    tenancies: 'SELECT r.dorm_id FROM tenancies s JOIN rooms r USING(room_id) WHERE tenancy_id=$1',
    meters: 'SELECT r.dorm_id FROM meter_readings m JOIN rooms r USING(room_id) WHERE reading_id=$1',
    invoices:
        'SELECT r.dorm_id FROM bills b JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) WHERE bill_id=$1',
    payments:
        'SELECT r.dorm_id FROM payments p JOIN bills b USING(bill_id) JOIN tenancies s USING(tenancy_id) JOIN rooms r USING(room_id) WHERE payment_id=$1',
    issues: 'SELECT r.dorm_id FROM issues i JOIN rooms r USING(room_id) WHERE issue_id=$1',
    'document-requirements': 'SELECT dorm_id FROM dorm_document_requirements WHERE requirement_id=$1',
};
