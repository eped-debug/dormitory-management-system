-- Migration: schema (32 tables, rev. 2026-10-21) -> schema_v2 (36 tables, rev. 2026-11-03).
-- Apply to a database that already holds the previous schema + functions_triggers.sql. One transaction: it either
-- applies completely or not at all. BACK UP FIRST. Afterwards run functions_triggers_v2.sql (safe to rerun).
-- Data that is migrated: bank accounts, staff permissions (memberships + invitations), registration identity
-- (name/phone/LINE id -> tenants), document requirements -> catalog.
-- Data that is lost on purpose: tenancy_rent_prices (table removed), tenancy_id in meter_photo_batches/meter_readings,
-- rooms.water_billing_type, registration hold/expiry columns, staff_invitations.validity_days_applied.
-- The migration STOPS (and changes nothing) if a tenant_registrations row has status 'expired':
-- resolve those rows by hand first (the status no longer exists).
BEGIN;

DO $$ BEGIN
 IF to_regclass('public.document_types') IS NOT NULL THEN
  RAISE EXCEPTION 'migration_v2 already applied';
 END IF;
 IF EXISTS (SELECT 1 FROM tenant_registrations WHERE status='expired') THEN
  RAISE EXCEPTION 'Resolve tenant_registrations rows with status expired before migrating';
 END IF;
END $$;

-- ===== 1. dorms: bank columns -> dorm_bank_accounts (many accounts per dorm) =====
CREATE TABLE dorm_bank_accounts (
 bank_account_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 bank_name VARCHAR(150) NOT NULL CHECK(length(btrim(bank_name))>0),
 bank_account_number VARCHAR(30) NOT NULL CHECK(bank_account_number ~ '^[0-9]+$'),
 bank_account_name VARCHAR(150) NOT NULL CHECK(length(btrim(bank_account_name))>0),
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(dorm_id,bank_name,bank_account_number)
);
INSERT INTO dorm_bank_accounts(dorm_id,bank_name,bank_account_number,bank_account_name)
SELECT dorm_id,bank_name,bank_account_number,bank_account_name FROM dorms WHERE bank_name IS NOT NULL;
ALTER TABLE dorms DROP CONSTRAINT ck_dorm_bank_account_complete;
ALTER TABLE dorms DROP COLUMN bank_name, DROP COLUMN bank_account_number, DROP COLUMN bank_account_name;

-- ===== 2. dorm_settings =====
DO $$ DECLARE n INT; BEGIN
 SELECT count(*) INTO n FROM dorm_settings WHERE invoice_send_day>28;
 IF n>0 THEN RAISE NOTICE '% dorm(s) had invoice_send_day above 28; set to 28', n; END IF;
END $$;
UPDATE dorm_settings SET invoice_send_day=28 WHERE invoice_send_day>28;
ALTER TABLE dorm_settings DROP CONSTRAINT dorm_settings_invoice_send_day_check;
ALTER TABLE dorm_settings ADD CONSTRAINT dorm_settings_invoice_send_day_check CHECK(invoice_send_day BETWEEN 1 AND 28);
ALTER TABLE dorm_settings DROP COLUMN registration_hold_days;

-- ===== 3. price tables: effective_month -> effective_from (a date, not forced to day 1) =====
ALTER TABLE room_type_prices DROP CONSTRAINT room_type_prices_effective_month_check;
ALTER TABLE room_type_prices RENAME COLUMN effective_month TO effective_from;
ALTER TABLE room_type_prices RENAME CONSTRAINT room_type_prices_room_type_id_effective_month_key
 TO room_type_prices_room_type_id_effective_from_key;
ALTER TABLE dorm_charge_prices DROP CONSTRAINT dorm_charge_prices_effective_month_check;
ALTER TABLE dorm_charge_prices RENAME COLUMN effective_month TO effective_from;
ALTER TABLE dorm_charge_prices RENAME CONSTRAINT dorm_charge_prices_charge_type_id_effective_month_key
 TO dorm_charge_prices_charge_type_id_effective_from_key;

-- ===== 4. staff permissions -> normalised tables =====
CREATE TABLE permissions (
 permission_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 permission_code VARCHAR(50) NOT NULL UNIQUE CHECK(permission_code ~ '^[a-z][a-z0-9_]*$'),
 permission_name VARCHAR(150) NOT NULL CHECK(length(btrim(permission_name))>0),
 description TEXT,
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO permissions(permission_code,permission_name,description) VALUES
 ('can_manage_rooms','จัดการห้องพัก','เพิ่ม/แก้ห้อง ประเภทห้อง อุปกรณ์'),
 ('can_review_registrations','ตรวจคำขอลงทะเบียน','ตรวจและอนุมัติ/ปฏิเสธคำขอลงทะเบียน และเอกสาร'),
 ('can_manage_tenancies','จัดการการเข้าพัก','จัดการการเข้าพัก ย้ายห้อง สิ้นสุดการเช่า'),
 ('can_capture_water','ถ่ายภาพมิเตอร์น้ำ','ถ่ายภาพมิเตอร์น้ำ'),
 ('can_capture_electric','ถ่ายภาพมิเตอร์ไฟ','ถ่ายภาพมิเตอร์ไฟฟ้า'),
 ('can_record_water','กรอกเลขมิเตอร์น้ำ','กรอกเลขมิเตอร์น้ำ'),
 ('can_record_electric','กรอกเลขมิเตอร์ไฟ','กรอกเลขมิเตอร์ไฟฟ้า'),
 ('can_review_water','ตรวจยืนยันมิเตอร์น้ำ','ตรวจยืนยันเลขมิเตอร์น้ำ'),
 ('can_review_electric','ตรวจยืนยันมิเตอร์ไฟ','ตรวจยืนยันเลขมิเตอร์ไฟฟ้า'),
 ('can_manage_bills','จัดการใบแจ้งหนี้','สร้าง ออก ยกเลิกใบแจ้งหนี้'),
 ('can_verify_payments','ตรวจการชำระเงิน','ตรวจหลักฐานการชำระเงิน'),
 ('can_manage_repairs','จัดการแจ้งซ่อม','จัดการแจ้งซ่อมและนัดหมาย'),
 ('can_send_notifications','ส่งการแจ้งเตือน','ส่งการแจ้งเตือนและประกาศ');
CREATE TABLE dorm_membership_permissions (
 membership_id INT NOT NULL REFERENCES dorm_memberships ON DELETE RESTRICT,
 permission_id INT NOT NULL REFERENCES permissions ON DELETE RESTRICT,
 granted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(membership_id,permission_id)
);
-- every boolean column that is true becomes one row (column name = permission_code)
INSERT INTO dorm_membership_permissions(membership_id,permission_id)
SELECT m.membership_id,p.permission_id
FROM dorm_memberships m CROSS JOIN LATERAL jsonb_each(to_jsonb(m)) kv
JOIN permissions p ON p.permission_code=kv.key
WHERE kv.value='true'::jsonb;
ALTER TABLE dorm_memberships
 DROP COLUMN can_manage_rooms, DROP COLUMN can_review_registrations, DROP COLUMN can_manage_tenancies,
 DROP COLUMN can_capture_water, DROP COLUMN can_capture_electric, DROP COLUMN can_record_water,
 DROP COLUMN can_record_electric, DROP COLUMN can_review_water, DROP COLUMN can_review_electric,
 DROP COLUMN can_manage_bills, DROP COLUMN can_verify_payments, DROP COLUMN can_manage_repairs,
 DROP COLUMN can_send_notifications;

CREATE TABLE staff_invitation_permissions (
 invitation_id INT NOT NULL REFERENCES staff_invitations ON DELETE RESTRICT,
 permission_id INT NOT NULL REFERENCES permissions ON DELETE RESTRICT,
 PRIMARY KEY(invitation_id,permission_id)
);
INSERT INTO staff_invitation_permissions(invitation_id,permission_id)
SELECT i.invitation_id,p.permission_id
FROM staff_invitations i CROSS JOIN LATERAL jsonb_each(i.permissions) kv
JOIN permissions p ON p.permission_code=kv.key
WHERE kv.value='true'::jsonb;
ALTER TABLE staff_invitations DROP COLUMN permissions, DROP COLUMN validity_days_applied;  -- their CHECKs go with them
CREATE OR REPLACE FUNCTION public.snapshot_invitation_validity()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE days_value INT;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT staff_invitation_valid_days INTO days_value FROM dorm_settings WHERE dorm_id=NEW.dorm_id FOR SHARE;
  IF days_value IS NULL THEN RAISE EXCEPTION 'Configure staff_invitation_valid_days for this dorm first'; END IF;
  NEW.expires_at:=NEW.created_at + days_value * interval '24 hours';
 ELSE
  IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.dorm_id IS DISTINCT FROM OLD.dorm_id
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
   RAISE EXCEPTION 'Revoke and reissue an invitation to change its expiry';
  END IF;
 END IF;
 RETURN NEW;
END; $$;

-- ===== 5. rooms: water billing type is a per-dorm setting only =====
DO $$ DECLARE n INT; BEGIN
 SELECT count(*) INTO n FROM rooms r JOIN dorm_settings s ON s.dorm_id=r.dorm_id
 WHERE r.water_billing_type<>s.default_water_billing;
 IF n>0 THEN RAISE NOTICE '% room(s) differed from their dorm''s default_water_billing; per-room value is dropped', n; END IF;
END $$;
ALTER TABLE rooms DROP COLUMN water_billing_type;

-- ===== 6. tenants: clearer LINE id names =====
ALTER TABLE tenants RENAME COLUMN liff_user_id TO line_liff_user_id;
ALTER TABLE tenants RENAME COLUMN oa_user_id TO line_oa_user_id;
ALTER TABLE tenants RENAME CONSTRAINT tenants_dorm_id_liff_user_id_key TO tenants_dorm_id_line_liff_user_id_key;
ALTER TABLE tenants RENAME CONSTRAINT tenants_dorm_id_oa_user_id_key TO tenants_dorm_id_line_oa_user_id_key;

-- ===== 7. tenancy_rent_prices removed =====
DROP TABLE tenancy_rent_prices;

-- ===== 8. tenant_registrations: point to tenants, no room hold =====
DROP TRIGGER trg_registration_hold ON tenant_registrations;
DROP FUNCTION public.snapshot_registration_hold();
-- people who registered but have no tenants row yet get one (latest registration details win)
INSERT INTO tenants(dorm_id,line_liff_user_id,full_name,phone)
SELECT DISTINCT ON (r.dorm_id,r.liff_user_id) r.dorm_id,r.liff_user_id,r.full_name,r.phone
FROM tenant_registrations r
WHERE NOT EXISTS (SELECT 1 FROM tenants t WHERE t.dorm_id=r.dorm_id AND t.line_liff_user_id=r.liff_user_id)
ORDER BY r.dorm_id,r.liff_user_id,r.created_at DESC;
ALTER TABLE tenant_registrations ADD COLUMN tenant_id INT, ADD COLUMN cancelled_by_tenant_id INT;
UPDATE tenant_registrations r SET tenant_id=t.tenant_id
FROM tenants t WHERE t.dorm_id=r.dorm_id AND t.line_liff_user_id=r.liff_user_id;
UPDATE tenant_registrations SET cancelled_by_tenant_id=tenant_id WHERE cancelled_by_liff_user_id IS NOT NULL;
ALTER TABLE tenant_registrations DROP CONSTRAINT ck_registration_review;
ALTER TABLE tenant_registrations DROP CONSTRAINT ck_registration_cancellation;
DROP INDEX uq_pending_registration;
DROP INDEX idx_registration_expiry;
DROP INDEX uq_pending_registration_room;
ALTER TABLE tenant_registrations
 DROP COLUMN liff_user_id, DROP COLUMN full_name, DROP COLUMN phone,
 DROP COLUMN hold_days_applied, DROP COLUMN hold_expires_at, DROP COLUMN expired_at,
 DROP COLUMN cancelled_by_liff_user_id;                      -- hold/expiry CHECKs go with the columns
-- registration_status_type without 'expired'
CREATE TYPE registration_status_type_new AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
ALTER TABLE tenant_registrations ALTER COLUMN status DROP DEFAULT;
ALTER TABLE tenant_registrations ALTER COLUMN status TYPE registration_status_type_new USING status::text::registration_status_type_new;
ALTER TABLE tenant_registrations ALTER COLUMN status SET DEFAULT 'pending';
DROP TYPE registration_status_type;
ALTER TYPE registration_status_type_new RENAME TO registration_status_type;
ALTER TABLE tenant_registrations
 ALTER COLUMN car_count DROP NOT NULL, ALTER COLUMN car_count DROP DEFAULT,
 ALTER COLUMN motorcycle_count DROP NOT NULL, ALTER COLUMN motorcycle_count DROP DEFAULT,
 ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE tenant_registrations
 ADD FOREIGN KEY(dorm_id,tenant_id) REFERENCES tenants(dorm_id,tenant_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY(cancelled_by_tenant_id) REFERENCES tenants ON DELETE RESTRICT;
ALTER TABLE tenant_registrations RENAME CONSTRAINT uq_registration_dorm TO tenant_registrations_dorm_id_registration_id_key;
ALTER TABLE tenant_registrations RENAME CONSTRAINT tenant_registrations_check4 TO tenant_registrations_check;
ALTER TABLE tenant_registrations ADD CONSTRAINT ck_registration_review CHECK(
 (status IN ('pending','cancelled') AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL AND tenancy_id IS NULL)
 OR (status='approved' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NOT NULL)
 OR (status='rejected' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NULL AND review_note IS NOT NULL AND length(btrim(review_note))>0));
ALTER TABLE tenant_registrations ADD CONSTRAINT ck_registration_cancellation CHECK(
 (status='cancelled' AND cancelled_at IS NOT NULL AND cancelled_at>=created_at
 AND num_nonnulls(cancelled_by_admin_id,cancelled_by_tenant_id)=1
 AND (cancelled_by_tenant_id IS NULL OR cancelled_by_tenant_id=tenant_id))
 OR (status<>'cancelled' AND cancelled_at IS NULL AND cancellation_reason IS NULL
 AND cancelled_by_admin_id IS NULL AND cancelled_by_tenant_id IS NULL));
CREATE UNIQUE INDEX uq_pending_registration ON tenant_registrations(tenant_id) WHERE status='pending';

-- ===== 9. room_equipment: dorm_id + device details =====
ALTER TABLE room_equipment ADD COLUMN dorm_id INT, ADD COLUMN brand VARCHAR(100),
 ADD COLUMN model VARCHAR(100), ADD COLUMN details TEXT;
UPDATE room_equipment e SET dorm_id=r.dorm_id FROM rooms r WHERE r.room_id=e.room_id;
ALTER TABLE room_equipment ALTER COLUMN dorm_id SET NOT NULL;
ALTER TABLE room_equipment DROP CONSTRAINT room_equipment_room_id_fkey;
ALTER TABLE room_equipment
 ADD FOREIGN KEY(dorm_id) REFERENCES dorms ON DELETE RESTRICT,
 ADD FOREIGN KEY(dorm_id,room_id) REFERENCES rooms(dorm_id,room_id) ON DELETE RESTRICT;

-- ===== 10. meter tables: tenancy_id removed =====
-- (dropping the column also drops its composite FK and the actor CHECK; both are rebuilt without it)
ALTER TABLE meter_photo_batches DROP COLUMN tenancy_id;
ALTER TABLE meter_photo_batches ADD CONSTRAINT meter_photo_batches_check1 CHECK(
 (taken_by_admin_id IS NOT NULL AND taken_by_tenant_id IS NULL)
 OR(taken_by_admin_id IS NULL AND taken_by_tenant_id IS NOT NULL AND room_id IS NOT NULL));
ALTER TABLE meter_readings DROP COLUMN tenancy_id;
ALTER TABLE meter_readings ADD FOREIGN KEY(submitted_by_tenant_id) REFERENCES tenants ON DELETE RESTRICT;
ALTER TABLE meter_readings ADD CONSTRAINT meter_readings_check2 CHECK(
 (submitted_by_admin_id IS NOT NULL AND submitted_by_tenant_id IS NULL)
 OR(submitted_by_admin_id IS NULL AND submitted_by_tenant_id IS NOT NULL));

-- ===== 11. document catalog =====
CREATE TABLE document_types (
 document_type_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 document_name VARCHAR(150) NOT NULL UNIQUE CHECK(length(btrim(document_name))>0),
 accepted_file_types TEXT[] NOT NULL DEFAULT ARRAY['pdf','jpg','png']
 CHECK(cardinality(accepted_file_types)>0 AND accepted_file_types <@ ARRAY['pdf','jpg','png']),
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO document_types(document_name) SELECT DISTINCT document_name FROM dorm_document_requirements;
ALTER TABLE dorm_document_requirements ADD COLUMN document_type_id INT;
UPDATE dorm_document_requirements q SET document_type_id=d.document_type_id
FROM document_types d WHERE d.document_name=q.document_name;
ALTER TABLE dorm_document_requirements ALTER COLUMN document_type_id SET NOT NULL;
ALTER TABLE dorm_document_requirements DROP COLUMN document_name;   -- its CHECK and UNIQUE(dorm_id,document_name) go with it
ALTER TABLE dorm_document_requirements
 ADD FOREIGN KEY(document_type_id) REFERENCES document_types ON DELETE RESTRICT,
 ADD UNIQUE(dorm_id,document_type_id);

COMMIT;
