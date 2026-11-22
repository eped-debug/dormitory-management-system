'use strict';
module.exports = {
    activeApplicant: (db, id) =>
        db.query("SELECT admin_id FROM admins WHERE admin_id=$1 AND role='staff' AND is_active", [id]),
    createAccount: (db, p) =>
        db.query(
            "INSERT INTO admins(full_name,email,phone,password_hash,role,is_active) VALUES($1,$2,$3,$4,'staff',true) RETURNING admin_id,full_name,email,phone,role",
            p,
        ),
    createPending: (db, id) =>
        db.query('INSERT INTO staff_registrations(admin_id) VALUES($1) RETURNING registration_id,status', [
            id,
        ]),
    lockApplicant: (db, id) =>
        db.query("SELECT admin_id FROM admins WHERE admin_id=$1 AND role='staff' AND is_active FOR UPDATE", [
            id,
        ]),
    status: (db, id) =>
        db.query(
            'SELECT registration_id,status,review_note,created_at,reviewed_at FROM staff_registrations WHERE admin_id=$1 ORDER BY registration_id DESC LIMIT 1',
            [id],
        ),
    search: (db, p) =>
        db.query(
            `SELECT r.registration_id,a.full_name,a.phone,r.created_at FROM staff_registrations r JOIN admins a USING(admin_id)
        WHERE r.status='pending' AND a.role='staff' AND a.is_active AND regexp_replace(a.phone,'[^0-9]','','g')=$1 AND lower(btrim(a.full_name))=lower($2)
        AND NOT EXISTS(SELECT 1 FROM dorm_memberships m WHERE m.admin_id=a.admin_id) ORDER BY r.created_at LIMIT 10`,
            p,
        ),
    lock: (db, id) =>
        db.query(
            "SELECT r.* FROM staff_registrations r JOIN admins a USING(admin_id) WHERE registration_id=$1 AND a.role='staff' AND a.is_active FOR UPDATE OF r,a",
            [id],
        ),
    existingMembership: (db, id) =>
        db.query('SELECT membership_id FROM dorm_memberships WHERE admin_id=$1', [id]),
    createMembership: (db, p) =>
        db.query('INSERT INTO dorm_memberships(dorm_id,admin_id) VALUES($1,$2) RETURNING membership_id', p),
    review: (db, p) =>
        db.query(
            'UPDATE staff_registrations SET status=$1,dorm_id=$2,membership_id=$3,reviewed_by_admin_id=$4,reviewed_at=now(),review_note=$5 WHERE registration_id=$6',
            p,
        ),
};
