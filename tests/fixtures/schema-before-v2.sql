-- Application copy: destructive trailing schema reset removed; original kept in database/reference-20261027.
-- Dormitory Management: 32 tables, fresh-database draft, 2026-10-20.
-- Run ONLY on an empty database, then functions_triggers.sql.
-- Do not combine with the October 19 migration. No live database is modified by this file.
-- Owner: many dorms. Staff: one dorm. No username. Electricity: metered only.
-- Configurable settings are per dorm; snapshots preserve existing request deadlines.
-- NULL hold/invitation settings mean NOT CONFIGURED, not unlimited time.
-- Set them via the settings page before accepting registrations or issuing invitations.
-- price_notice_days defaults to 30; its future changes are owner-configurable.
-- Permission checks, authenticated actors, audit writes and scheduled expiry need backend code.

BEGIN;

CREATE TYPE admin_role_type AS ENUM ('owner', 'staff');
CREATE TYPE charge_calculation_type AS ENUM ('flat_monthly', 'per_unit');
CREATE TYPE document_review_status_type AS ENUM ('pending', 'approved', 'needs_correction');
CREATE TYPE water_billing_type AS ENUM ('metered', 'flat');
CREATE TYPE penalty_kind_type AS ENUM ('daily', 'weekly', 'monthly');
CREATE TYPE room_status_type AS ENUM ('vacant', 'occupied', 'maintenance');
CREATE TYPE registration_status_type AS ENUM ('pending', 'approved', 'rejected', 'cancelled', 'expired');
CREATE TYPE equipment_condition_type AS ENUM ('normal', 'damaged');
CREATE TYPE utility_kind_type AS ENUM ('water', 'electric');
CREATE TYPE reading_status_type AS ENUM ('pending_review', 'needs_correction', 'confirmed');
CREATE TYPE bill_document_status_type AS ENUM ('draft', 'issued', 'cancelled');
CREATE TYPE bill_payment_status_type AS ENUM ('unpaid', 'pending_verify', 'paid');
CREATE TYPE payment_method_type AS ENUM ('transfer', 'cash');
CREATE TYPE verify_status_type AS ENUM ('pending', 'verified', 'rejected');
CREATE TYPE issue_category_type AS ENUM ('water', 'electric', 'air_conditioner', 'equipment', 'other');
CREATE TYPE issue_priority_type AS ENUM ('normal', 'urgent');
CREATE TYPE issue_status_type AS ENUM ('pending', 'in_progress', 'done', 'cancelled');
CREATE TYPE notification_type AS ENUM ('invoice', 'payment', 'repair', 'price_announcement');
CREATE TYPE notification_status_type AS ENUM ('pending', 'sent', 'failed');
CREATE TYPE audit_actor_type AS ENUM ('admin', 'tenant', 'system');

CREATE TABLE admins (
 admin_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 email VARCHAR(255) NOT NULL UNIQUE CHECK(email=lower(btrim(email))),
 password_hash TEXT NOT NULL,
 role admin_role_type NOT NULL,
 full_name VARCHAR(150) NOT NULL,
 phone VARCHAR(30) NOT NULL,
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE dorms (
 dorm_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 name VARCHAR(150) NOT NULL,
 address TEXT NOT NULL,
 road VARCHAR(150),
 province VARCHAR(100) NOT NULL CHECK(length(btrim(province)) > 0),
 district VARCHAR(100) NOT NULL CHECK(length(btrim(district)) > 0),
 subdistrict VARCHAR(100) NOT NULL CHECK(length(btrim(subdistrict)) > 0),
 postal_code VARCHAR(5) NOT NULL CHECK(postal_code ~ '^[0-9]{5}$'),
 phone VARCHAR(30),
 promptpay_id VARCHAR(20),
 bank_name VARCHAR(150) CHECK(length(btrim(bank_name))>0),
 bank_account_number VARCHAR(30) CHECK(bank_account_number ~ '^[0-9]+$'),
 bank_account_name VARCHAR(150) CHECK(length(btrim(bank_account_name))>0),
 CONSTRAINT ck_dorm_bank_account_complete CHECK(
 num_nonnulls(bank_name,bank_account_number,bank_account_name) IN (0,3)),
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE dorm_settings (
 created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 dorm_id INT PRIMARY KEY REFERENCES dorms ON DELETE RESTRICT,
 default_water_billing water_billing_type NOT NULL DEFAULT 'metered',
 invoice_auto_send BOOLEAN NOT NULL DEFAULT false,
 invoice_send_day SMALLINT NOT NULL DEFAULT 1 CHECK(invoice_send_day BETWEEN 1 AND 31),
 invoice_send_time TIME NOT NULL DEFAULT '06:00',
 registration_hold_days INT CHECK(registration_hold_days>0),
 staff_invitation_valid_days INT CHECK(staff_invitation_valid_days>0),
 price_notice_days INT NOT NULL DEFAULT 30 CHECK(price_notice_days>=0),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE room_types (
 created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 room_type_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 type_name VARCHAR(100) NOT NULL CHECK(length(btrim(type_name))>0),
 description TEXT,
 is_active BOOLEAN NOT NULL DEFAULT true,
 UNIQUE(dorm_id,type_name),
 UNIQUE(dorm_id,room_type_id)
);
CREATE TABLE room_type_prices (
 room_type_price_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 room_type_id INT NOT NULL REFERENCES room_types ON DELETE RESTRICT,
 price NUMERIC(10,2) NOT NULL CHECK(price>=0),
 effective_month DATE NOT NULL CHECK(extract(day FROM effective_month)=1),
 created_by_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(room_type_id,effective_month)
);
CREATE TABLE dorm_memberships (
 membership_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 can_manage_rooms BOOLEAN NOT NULL DEFAULT false,
 can_review_registrations BOOLEAN NOT NULL DEFAULT false,
 can_manage_tenancies BOOLEAN NOT NULL DEFAULT false,
 can_capture_water BOOLEAN NOT NULL DEFAULT false,
 can_capture_electric BOOLEAN NOT NULL DEFAULT false,
 can_record_water BOOLEAN NOT NULL DEFAULT false,
 can_record_electric BOOLEAN NOT NULL DEFAULT false,
 can_review_water BOOLEAN NOT NULL DEFAULT false,
 can_review_electric BOOLEAN NOT NULL DEFAULT false,
 can_manage_bills BOOLEAN NOT NULL DEFAULT false,
 can_verify_payments BOOLEAN NOT NULL DEFAULT false,
 can_manage_repairs BOOLEAN NOT NULL DEFAULT false,
 can_send_notifications BOOLEAN NOT NULL DEFAULT false,
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(admin_id)
);
CREATE TABLE rooms (
 room_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 room_number VARCHAR(20) NOT NULL,
 floor INT NOT NULL,
 room_type_id INT NOT NULL,
 water_billing_type water_billing_type NOT NULL DEFAULT 'metered',
 initial_water_value NUMERIC(12,2) CHECK(initial_water_value>=0),
 initial_water_at TIMESTAMPTZ,
 initial_electric_value NUMERIC(12,2) CHECK(initial_electric_value>=0),
 initial_electric_at TIMESTAMPTZ,
 status room_status_type NOT NULL DEFAULT 'vacant',
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(dorm_id,room_type_id) REFERENCES room_types(dorm_id,room_type_id) ON DELETE RESTRICT,
 UNIQUE(dorm_id,room_number), UNIQUE(dorm_id,room_id),
 CHECK((initial_water_value IS NULL)=(initial_water_at IS NULL)),
 CHECK((initial_electric_value IS NULL)=(initial_electric_at IS NULL))
);
CREATE TABLE tenants (
 tenant_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 liff_user_id VARCHAR(64) NOT NULL,
 oa_user_id VARCHAR(64),
 oa_linked_at TIMESTAMPTZ,
 full_name VARCHAR(150) NOT NULL,
 phone VARCHAR(30) NOT NULL,
 address TEXT,
 road VARCHAR(150),
 province VARCHAR(100),
 district VARCHAR(100),
 subdistrict VARCHAR(100),
 postal_code VARCHAR(5) CHECK(postal_code IS NULL OR postal_code ~ '^[0-9]{5}$'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(dorm_id,liff_user_id), UNIQUE(dorm_id,oa_user_id), UNIQUE(dorm_id,tenant_id),
 CHECK((oa_user_id IS NULL)=(oa_linked_at IS NULL))
);
CREATE TABLE tenancies (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 tenancy_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id INT NOT NULL ,
 dorm_id int not null references dorms on delete restrict,
 room_id INT NOT NULL ,
 started_at DATE NOT NULL,
 ended_at DATE,
 car_count INT NOT NULL DEFAULT 0 CHECK(car_count>=0),
 motorcycle_count INT NOT NULL DEFAULT 0 CHECK(motorcycle_count>=0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(tenancy_id,tenant_id,room_id),
 FOREIGN KEY(dorm_id, tenant_id) references tenants(dorm_id, tenant_id) on delete restrict,
 FOREIGN KEY(dorm_id, room_id) references rooms(dorm_id, room_id) on delete restrict,
 CHECK(ended_at IS NULL OR ended_at>=started_at)
);
CREATE UNIQUE INDEX uq_open_tenant_stay ON tenancies(tenant_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX uq_open_room_stay ON tenancies(room_id) WHERE ended_at IS NULL;
CREATE TABLE tenancy_rent_prices (
 tenancy_rent_price_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenancy_id INT NOT NULL REFERENCES tenancies ON DELETE RESTRICT,
 rent_amount NUMERIC(10,2) NOT NULL CHECK(rent_amount>=0),
 effective_month DATE NOT NULL CHECK(extract(day FROM effective_month)=1),
 created_by_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(tenancy_id,effective_month)
);
CREATE TABLE tenant_registrations (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 registration_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 liff_user_id VARCHAR(64) NOT NULL,
 full_name VARCHAR(150) NOT NULL,
 phone VARCHAR(30) NOT NULL,
 requested_room_id INT NOT NULL,
 car_count INT NOT NULL DEFAULT 0 CHECK(car_count>=0),
 motorcycle_count INT NOT NULL DEFAULT 0 CHECK(motorcycle_count>=0),
 hold_days_applied INT NOT NULL CHECK(hold_days_applied>0),
 hold_expires_at TIMESTAMPTZ NOT NULL,
 expired_at TIMESTAMPTZ,
 CHECK(hold_expires_at>created_at),
 CHECK((status='expired')=(expired_at IS NOT NULL)),
 CHECK(expired_at IS NULL OR expired_at>=hold_expires_at),
 status registration_status_type NOT NULL DEFAULT 'pending',
 reviewed_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 reviewed_at TIMESTAMPTZ,
 review_note TEXT,
 tenancy_id INT REFERENCES tenancies ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(dorm_id,requested_room_id) REFERENCES rooms(dorm_id,room_id) ON DELETE RESTRICT,
 CHECK((status='pending' AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL AND tenancy_id IS NULL)
 OR(status='approved' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NOT NULL)
 OR(status='rejected' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NULL AND review_note IS NOT NULL AND length(btrim(review_note))>0)),
 CHECK(reviewed_at IS NULL OR reviewed_at>=created_at)
);
ALTER TABLE tenant_registrations ADD CONSTRAINT uq_registration_dorm UNIQUE(dorm_id,registration_id);
CREATE UNIQUE INDEX uq_pending_registration ON tenant_registrations(dorm_id,liff_user_id) WHERE status='pending';
CREATE TABLE room_equipment (
 created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 room_equipment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 room_id INT NOT NULL REFERENCES rooms ON DELETE RESTRICT,
 equipment_name VARCHAR(150) NOT NULL,
 quantity INT NOT NULL DEFAULT 1 CHECK(quantity>0),
 condition equipment_condition_type NOT NULL DEFAULT 'normal',
 damage_description TEXT,
 checked_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 checked_at TIMESTAMPTZ
);
CREATE TABLE dorm_meter_permissions (
 created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 dorm_meter_permission_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 utility_type utility_kind_type NOT NULL,
 tenant_can_capture BOOLEAN NOT NULL DEFAULT false,
 tenant_can_record BOOLEAN NOT NULL DEFAULT false,
 UNIQUE(dorm_id,utility_type)
);
CREATE TABLE meter_photo_batches (
 batch_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 floor INT,
 room_id INT,
 utility_type utility_kind_type NOT NULL,
 billing_month DATE NOT NULL CHECK(extract(day FROM billing_month)=1),
 photo_url TEXT NOT NULL,
 taken_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 taken_by_tenant_id INT,
 tenancy_id INT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(dorm_id,room_id) REFERENCES rooms(dorm_id,room_id) ON DELETE RESTRICT,
 FOREIGN KEY(dorm_id,taken_by_tenant_id) REFERENCES tenants(dorm_id,tenant_id) ON DELETE RESTRICT,
 FOREIGN KEY(tenancy_id,taken_by_tenant_id,room_id) REFERENCES tenancies(tenancy_id,tenant_id,room_id) ON DELETE RESTRICT,
 CHECK((floor IS NOT NULL)<>(room_id IS NOT NULL)),
 CHECK((taken_by_admin_id IS NOT NULL AND taken_by_tenant_id IS NULL AND tenancy_id IS NULL)
 OR(taken_by_admin_id IS NULL AND taken_by_tenant_id IS NOT NULL AND tenancy_id IS NOT NULL AND room_id IS NOT NULL))
);
CREATE TABLE meter_readings (
 reading_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 room_id INT NOT NULL REFERENCES rooms ON DELETE RESTRICT,
 utility_type utility_kind_type NOT NULL,
 billing_month DATE NOT NULL CHECK(extract(day FROM billing_month)=1),
 period_start TIMESTAMPTZ NOT NULL,
 period_end TIMESTAMPTZ NOT NULL,
 previous_value NUMERIC(12,2) NOT NULL CHECK(previous_value>=0),
 current_value NUMERIC(12,2) NOT NULL CHECK(current_value>=previous_value),
 consumption_units NUMERIC(12,2) GENERATED ALWAYS AS (current_value-previous_value) STORED,
 batch_id INT NOT NULL REFERENCES meter_photo_batches ON DELETE RESTRICT,
 submitted_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 submitted_by_tenant_id INT,
 tenancy_id INT,
 status reading_status_type NOT NULL DEFAULT 'pending_review',
 reviewed_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 reviewed_at TIMESTAMPTZ,
 review_note TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(room_id,utility_type,billing_month),
 FOREIGN KEY(tenancy_id,submitted_by_tenant_id,room_id) REFERENCES tenancies(tenancy_id,tenant_id,room_id) ON DELETE RESTRICT,
 CHECK(period_end>period_start),
 CHECK((submitted_by_admin_id IS NOT NULL AND submitted_by_tenant_id IS NULL AND tenancy_id IS NULL)
 OR(submitted_by_admin_id IS NULL AND submitted_by_tenant_id IS NOT NULL AND tenancy_id IS NOT NULL)),
 CHECK((status='pending_review' AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL)
 OR(status IN('needs_correction','confirmed') AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK(status<>'needs_correction' OR(review_note IS NOT NULL AND length(btrim(review_note))>0))
);
CREATE TABLE dorm_charge_types (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 charge_type_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 charge_name VARCHAR(150) NOT NULL,
 charge_code VARCHAR(50) NOT NULL CHECK(length(btrim(charge_code))>0),
 calculation_method charge_calculation_type NOT NULL,
 CHECK(charge_code<>'late_fee'),
 CHECK((charge_code='electric' AND calculation_method='per_unit')
 OR(charge_code='water_metered' AND calculation_method='per_unit')
 OR(charge_code='water_flat' AND calculation_method='flat_monthly')

 OR(charge_code NOT IN('electric','water_metered','water_flat','late_fee') AND calculation_method IN('flat_monthly','per_unit'))),
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(dorm_id,charge_code),
 UNIQUE(dorm_id,charge_name)
);
CREATE TABLE dorm_charge_prices (
 charge_price_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 charge_type_id INT NOT NULL REFERENCES dorm_charge_types ON DELETE RESTRICT,
 amount NUMERIC(10,2) NOT NULL CHECK(amount>=0),
 effective_month DATE NOT NULL CHECK(extract(day FROM effective_month)=1),
 created_by_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(charge_type_id,effective_month)
);
CREATE TABLE bills (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 bill_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenancy_id INT NOT NULL REFERENCES tenancies ON DELETE RESTRICT,
 billing_month DATE NOT NULL CHECK(extract(day FROM billing_month)=1),
 due_date DATE NOT NULL,
 base_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(base_amount>=0),
 document_status bill_document_status_type NOT NULL DEFAULT 'draft',
 payment_status bill_payment_status_type NOT NULL DEFAULT 'unpaid',
 issued_at TIMESTAMPTZ,
 cancelled_at TIMESTAMPTZ,
 cancellation_reason TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(due_date>=billing_month),
 CHECK((document_status='draft' AND issued_at IS NULL AND cancelled_at IS NULL AND payment_status='unpaid')
 OR(document_status='issued' AND issued_at IS NOT NULL AND cancelled_at IS NULL)
 OR(document_status='cancelled' AND cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND length(btrim(cancellation_reason))>0 AND payment_status='unpaid'))
);
CREATE UNIQUE INDEX uq_active_bill_month ON bills(tenancy_id,billing_month) WHERE document_status<>'cancelled';
CREATE TABLE bill_items (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 bill_item_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 bill_id INT NOT NULL REFERENCES bills ON DELETE RESTRICT,
 charge_type_id INT REFERENCES dorm_charge_types ON DELETE RESTRICT,
 reading_id INT REFERENCES meter_readings ON DELETE RESTRICT,
 item_name VARCHAR(150) NOT NULL,
 quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK(quantity>=0),
 unit_price NUMERIC(10,2) NOT NULL CHECK(unit_price>=0),
 amount NUMERIC(20,2) GENERATED ALWAYS AS (round(quantity*unit_price,2)) STORED,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(bill_id,reading_id)
);
CREATE TABLE payments (
 payment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 UNIQUE(bill_id,payment_id),
 bill_id INT NOT NULL,
 method payment_method_type NOT NULL,
 amount NUMERIC(14,2) NOT NULL CHECK(amount>0),
 late_fee_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(late_fee_amount>=0 AND late_fee_amount<=amount),
 paid_at TIMESTAMPTZ NOT NULL,
 payment_proof_url TEXT NOT NULL,
 slip_hash VARCHAR(128),
 verify_status verify_status_type NOT NULL DEFAULT 'pending',
 verified_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 verified_at TIMESTAMPTZ,
 review_note TEXT,
 submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(bill_id) REFERENCES bills(bill_id) ON DELETE RESTRICT,
 CHECK(paid_at<=submitted_at),
 CHECK(verified_at IS NULL OR verified_at>=submitted_at),
 CHECK((verify_status='pending' AND verified_by_admin_id IS NULL AND verified_at IS NULL)
 OR(verify_status IN('verified','rejected') AND verified_by_admin_id IS NOT NULL AND verified_at IS NOT NULL)),
 CHECK(verify_status<>'rejected' OR(review_note IS NOT NULL AND length(btrim(review_note))>0))
);
CREATE UNIQUE INDEX uq_active_payment ON payments(bill_id) WHERE verify_status IN('pending','verified');
CREATE UNIQUE INDEX uq_active_slip ON payments(slip_hash) WHERE verify_status IN('pending','verified');
CREATE TABLE issues (
 issue_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id INT NOT NULL,
 tenancy_id INT NOT NULL,
 room_id INT NOT NULL,
 category issue_category_type NOT NULL,
 description TEXT NOT NULL,
 image_url TEXT,
 priority issue_priority_type NOT NULL DEFAULT 'normal',
 status issue_status_type NOT NULL DEFAULT 'pending',
 assigned_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 resolved_at TIMESTAMPTZ,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(tenancy_id,tenant_id,room_id) REFERENCES tenancies(tenancy_id,tenant_id,room_id) ON DELETE RESTRICT,
 UNIQUE(issue_id,tenant_id),
 CHECK((status='done' AND resolved_at IS NOT NULL) OR(status<>'done' AND resolved_at IS NULL))
);
CREATE TABLE line_oa_channels (
 line_oa_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL UNIQUE REFERENCES dorms ON DELETE RESTRICT,
 provider_id VARCHAR(100) NOT NULL,
 channel_id VARCHAR(100) NOT NULL UNIQUE,
 channel_secret_encrypted TEXT NOT NULL,
 access_token_encrypted TEXT NOT NULL,
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE line_notifications (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 notification_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id INT NOT NULL REFERENCES tenants ON DELETE RESTRICT,
 bill_id INT,
 issue_id INT,
 notification_type notification_type NOT NULL,
 message_payload JSONB NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(message_payload)='object'),
 dedupe_key TEXT NOT NULL UNIQUE,
 scheduled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status notification_status_type NOT NULL DEFAULT 'pending',
 attempt_count INT NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 sent_at TIMESTAMPTZ,
 error_message TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(bill_id) REFERENCES bills(bill_id) ON DELETE RESTRICT,
 FOREIGN KEY(issue_id,tenant_id) REFERENCES issues(issue_id,tenant_id) ON DELETE RESTRICT,
 CHECK((notification_type IN('invoice','payment') AND bill_id IS NOT NULL AND issue_id IS NULL)
 OR(notification_type='repair' AND issue_id IS NOT NULL AND bill_id IS NULL)),
 CHECK((status='sent' AND sent_at IS NOT NULL) OR(status<>'sent' AND sent_at IS NULL))
);
CREATE TABLE audit_logs (
 audit_log_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 actor_type audit_actor_type NOT NULL,
 admin_id INT REFERENCES admins ON DELETE RESTRICT,
 tenant_id INT,
 action VARCHAR(100) NOT NULL,
 target_table VARCHAR(100) NOT NULL,
 target_id INT,
 old_data JSONB,
 new_data JSONB,
 reason TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(dorm_id,tenant_id) REFERENCES tenants(dorm_id,tenant_id) ON DELETE RESTRICT,
 CHECK((actor_type='admin' AND admin_id IS NOT NULL AND tenant_id IS NULL)
 OR(actor_type='tenant' AND tenant_id IS NOT NULL AND admin_id IS NULL)
 OR(actor_type='system' AND admin_id IS NULL AND tenant_id IS NULL))
);

CREATE INDEX idx_dorm_owner ON dorms(owner_admin_id);
CREATE INDEX idx_membership_admin ON dorm_memberships(admin_id);
CREATE INDEX idx_registration_queue ON tenant_registrations(dorm_id,status,created_at);
CREATE INDEX idx_equipment_room ON room_equipment(room_id);
CREATE INDEX idx_photo_selection ON meter_photo_batches(dorm_id,billing_month,utility_type,floor,room_id);
CREATE INDEX idx_reading_photo ON meter_readings(batch_id);
CREATE INDEX idx_bill_tenancy ON bills(tenancy_id,billing_month);
CREATE INDEX idx_bill_item_reading ON bill_items(reading_id);
CREATE INDEX idx_payment_bill ON payments(bill_id);
CREATE INDEX idx_issue_room ON issues(room_id,status);
CREATE INDEX idx_issue_tenant ON issues(tenant_id);
CREATE INDEX idx_notification_queue ON line_notifications(status,scheduled_at);
CREATE INDEX idx_notification_bill ON line_notifications(bill_id);
CREATE INDEX idx_notification_issue ON line_notifications(issue_id);
CREATE INDEX idx_audit_dorm_date ON audit_logs(dorm_id,created_at);
CREATE TABLE dorm_document_requirements (
 requirement_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 document_name VARCHAR(150) NOT NULL CHECK(length(btrim(document_name))>0),
 instructions TEXT,
 is_required BOOLEAN NOT NULL DEFAULT true,
 is_active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(dorm_id,document_name),
 UNIQUE(dorm_id,requirement_id)
);
CREATE TABLE tenant_registration_documents (
 document_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 registration_id INT NOT NULL,
 requirement_id INT NOT NULL,
 attempt_no INT NOT NULL DEFAULT 1 CHECK(attempt_no>0),
 storage_key TEXT NOT NULL UNIQUE CHECK(length(btrim(storage_key))>0),
 original_filename VARCHAR(255) NOT NULL,
 review_status document_review_status_type NOT NULL DEFAULT 'pending',
 reviewed_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 reviewed_at TIMESTAMPTZ,
 review_note TEXT,
 submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(dorm_id,registration_id) REFERENCES tenant_registrations(dorm_id,registration_id) ON DELETE RESTRICT,
 FOREIGN KEY(dorm_id,requirement_id) REFERENCES dorm_document_requirements(dorm_id,requirement_id) ON DELETE RESTRICT,
 UNIQUE(registration_id,requirement_id,attempt_no),
 CHECK((review_status='pending' AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL)
 OR(review_status IN('approved','needs_correction') AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK(review_status<>'needs_correction' OR(review_note IS NOT NULL AND length(btrim(review_note))>0)),
 CHECK(reviewed_at IS NULL OR reviewed_at>=submitted_at)
);
CREATE UNIQUE INDEX uq_document_open_attempt ON tenant_registration_documents(registration_id,requirement_id)
 WHERE review_status IN('pending','approved');
CREATE INDEX idx_document_review_queue ON tenant_registration_documents(dorm_id,review_status,submitted_at);
CREATE INDEX idx_document_requirement ON tenant_registration_documents(requirement_id);
CREATE TYPE staff_invitation_status_type AS ENUM ('pending', 'accepted', 'expired', 'revoked');

CREATE TABLE staff_invitations (
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    invitation_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dorm_id INT NOT NULL REFERENCES dorms(dorm_id) ON DELETE RESTRICT,
    invited_by_admin_id INT NOT NULL REFERENCES admins(admin_id) ON DELETE RESTRICT,
    email VARCHAR(255) NOT NULL
        CHECK (email = lower(btrim(email)) AND length(email) > 0),
    token_hash VARCHAR(64) NOT NULL UNIQUE
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    permissions JSONB NOT NULL DEFAULT '{}',
    status staff_invitation_status_type NOT NULL DEFAULT 'pending',
    validity_days_applied INT NOT NULL CHECK(validity_days_applied>0),
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (expires_at > created_at),
    CHECK ((status = 'accepted' AND accepted_at IS NOT NULL)
        OR (status <> 'accepted' AND accepted_at IS NULL)),
    CHECK (accepted_at IS NULL OR
        (accepted_at >= created_at AND accepted_at < expires_at)),
    CHECK (jsonb_typeof(permissions) = 'object'),
    CHECK (permissions - ARRAY[
        'can_manage_rooms', 'can_review_registrations', 'can_manage_tenancies',
        'can_capture_water', 'can_capture_electric', 'can_record_water',
        'can_record_electric', 'can_review_water', 'can_review_electric',
        'can_manage_bills', 'can_verify_payments', 'can_manage_repairs',
        'can_send_notifications'
    ]::TEXT[] = '{}'::JSONB),
    CHECK (NOT jsonb_path_exists(permissions, '$.* ? (@.type() != "boolean")'))
);
CREATE UNIQUE INDEX uq_staff_invitation_pending_email
    ON staff_invitations(dorm_id, email) WHERE status = 'pending';
CREATE INDEX idx_staff_invitations_expiry
    ON staff_invitations(expires_at) WHERE status = 'pending';
CREATE INDEX idx_staff_invitations_inviter ON staff_invitations(invited_by_admin_id);
CREATE TABLE dorm_penalty_policies (
 penalty_policy_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms(dorm_id) ON DELETE RESTRICT,
 penalty_type penalty_kind_type NOT NULL,
 penalty_rate NUMERIC(10,2) NOT NULL CHECK(penalty_rate >= 0),
 grace_period_days INT NOT NULL DEFAULT 0 CHECK(grace_period_days >= 0),
 effective_from DATE NOT NULL,
 created_by_admin_id INT NOT NULL REFERENCES admins(admin_id) ON DELETE RESTRICT,
 reason TEXT NOT NULL CHECK(length(btrim(reason)) > 0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(dorm_id, effective_from)
);
CREATE TABLE bill_penalty_policies (
 bill_penalty_policy_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 bill_id INT NOT NULL REFERENCES bills(bill_id) ON DELETE RESTRICT,
 source_policy_id INT REFERENCES dorm_penalty_policies(penalty_policy_id) ON DELETE RESTRICT,
 penalty_type penalty_kind_type NOT NULL,
 penalty_rate NUMERIC(10,2) NOT NULL CHECK(penalty_rate >= 0),
 grace_period_days INT NOT NULL DEFAULT 0 CHECK(grace_period_days >= 0),
 effective_from DATE NOT NULL,
 accrued_before NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(accrued_before >= 0),
 created_by_admin_id INT REFERENCES admins(admin_id) ON DELETE RESTRICT,
 reason TEXT NOT NULL CHECK(length(btrim(reason)) > 0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(bill_id, effective_from)
);
CREATE INDEX idx_bill_penalty_source ON bill_penalty_policies(source_policy_id);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM tenant_registrations WHERE status='pending'
 GROUP BY dorm_id,requested_room_id HAVING count(*)>1) THEN
 RAISE EXCEPTION 'Multiple pending registrations reserve the same room. Resolve them explicitly before migration.';
 END IF;
END $$;
CREATE INDEX idx_registration_expiry ON tenant_registrations(hold_expires_at) WHERE status='pending';
CREATE UNIQUE INDEX uq_pending_registration_room
 ON tenant_registrations(dorm_id,requested_room_id) WHERE status='pending';

ALTER TABLE tenant_registrations
 ADD COLUMN cancelled_at TIMESTAMPTZ,
 ADD COLUMN cancellation_reason TEXT,
 ADD COLUMN cancelled_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 ADD COLUMN cancelled_by_liff_user_id VARCHAR(64);
DO $$ DECLARE c RECORD; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='tenant_registrations'::regclass
 AND contype='c' AND pg_get_constraintdef(oid) LIKE '%tenancy_id%' LOOP
 EXECUTE format('ALTER TABLE tenant_registrations DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE tenant_registrations ADD CONSTRAINT ck_registration_review CHECK(
 (status IN ('pending','cancelled','expired') AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL AND tenancy_id IS NULL)
 OR (status='approved' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NOT NULL)
 OR (status='rejected' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND tenancy_id IS NULL AND length(btrim(review_note))>0 AND review_note IS NOT NULL));
ALTER TABLE tenant_registrations ADD CONSTRAINT ck_registration_cancellation CHECK(
 (status='cancelled' AND cancelled_at IS NOT NULL AND cancelled_at>=created_at
 AND num_nonnulls(cancelled_by_admin_id,cancelled_by_liff_user_id)=1
 AND (cancelled_by_liff_user_id IS NULL OR cancelled_by_liff_user_id=liff_user_id))
 OR (status<>'cancelled' AND cancelled_at IS NULL AND cancellation_reason IS NULL
 AND cancelled_by_admin_id IS NULL AND cancelled_by_liff_user_id IS NULL));

CREATE TABLE password_reset_tokens (
 reset_token_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 token_hash VARCHAR(64) NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TIMESTAMPTZ NOT NULL,
 used_at TIMESTAMPTZ,
 revoked_at TIMESTAMPTZ,
 CHECK(expires_at>created_at),
 CHECK(used_at IS NULL OR (used_at>=created_at AND used_at<expires_at)),
 CHECK(revoked_at IS NULL OR revoked_at>=created_at),
 CHECK(num_nonnulls(used_at,revoked_at)<=1)
);
CREATE INDEX idx_password_reset_admin ON password_reset_tokens(admin_id);

ALTER TABLE issues ADD COLUMN started_at TIMESTAMPTZ,
 ADD COLUMN cancelled_at TIMESTAMPTZ,
 ADD COLUMN cancellation_reason TEXT,
 ADD COLUMN cancelled_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 ADD COLUMN cancelled_by_tenant_id INT REFERENCES tenants ON DELETE RESTRICT;
ALTER TABLE issues ADD CONSTRAINT ck_issue_cancel_metadata CHECK(
 (status='cancelled' AND cancelled_at IS NOT NULL AND num_nonnulls(cancelled_by_admin_id,cancelled_by_tenant_id)=1
 AND (cancelled_by_tenant_id IS NULL OR cancelled_by_tenant_id=tenant_id))
 OR (status<>'cancelled' AND cancelled_at IS NULL AND cancellation_reason IS NULL
 AND cancelled_by_admin_id IS NULL AND cancelled_by_tenant_id IS NULL));
ALTER TABLE issues ADD CONSTRAINT ck_issue_event_times CHECK(
 (started_at IS NULL OR (started_at>=reported_at AND status IN ('in_progress','done','cancelled')))
 AND (cancelled_at IS NULL OR cancelled_at>=reported_at)
 AND (started_at IS NULL OR resolved_at IS NULL OR resolved_at>=started_at)
 AND (started_at IS NULL OR cancelled_at IS NULL OR cancelled_at>=started_at)
);

CREATE TABLE issue_appointments (
 appointment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 issue_id INT NOT NULL REFERENCES issues ON DELETE RESTRICT,
 scheduled_at TIMESTAMPTZ NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'pending'
 CHECK(status IN ('pending','confirmed','cancelled','superseded','completed')),
 created_by_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 responded_by_tenant_id INT,
 responded_at TIMESTAMPTZ,
 cancelled_at TIMESTAMPTZ,
 cancellation_reason TEXT,
 superseded_at TIMESTAMPTZ,
 completed_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(issue_id,responded_by_tenant_id) REFERENCES issues(issue_id,tenant_id) ON DELETE RESTRICT,
 UNIQUE(issue_id,appointment_id),
 CHECK((responded_at IS NULL)=(responded_by_tenant_id IS NULL)),
 CHECK(responded_at IS NULL OR responded_at>=created_at),
 CHECK(status NOT IN ('confirmed','completed') OR responded_at IS NOT NULL),
 CHECK(status<>'pending' OR responded_at IS NULL),
 CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK((status='superseded')=(superseded_at IS NOT NULL)),
 CHECK((status='completed')=(completed_at IS NOT NULL)),
 CHECK(cancelled_at IS NULL OR cancelled_at>=created_at),
 CHECK(superseded_at IS NULL OR superseded_at>=created_at),
 CHECK(completed_at IS NULL OR completed_at>=responded_at)
);
CREATE UNIQUE INDEX uq_issue_active_appointment ON issue_appointments(issue_id)
 WHERE status IN ('pending','confirmed');

CREATE TABLE price_announcements (
 announcement_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id INT NOT NULL REFERENCES dorms ON DELETE RESTRICT,
 title VARCHAR(255) NOT NULL CHECK(length(btrim(title))>0),
 message TEXT NOT NULL CHECK(length(btrim(message))>0),
 effective_from DATE NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled')),
 created_by_admin_id INT NOT NULL REFERENCES admins ON DELETE RESTRICT,
 notice_days_applied INT CHECK(notice_days_applied>=0),
 published_at TIMESTAMPTZ,
 CHECK((published_at IS NULL)=(notice_days_applied IS NULL)),
 CHECK(published_at IS NULL OR effective_from >=
 (published_at AT TIME ZONE 'Asia/Bangkok')::date + notice_days_applied),
 cancelled_at TIMESTAMPTZ,
 cancellation_reason TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(status<>'published' OR published_at IS NOT NULL),
 CHECK(status<>'draft' OR published_at IS NULL),
 CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK(published_at IS NULL OR published_at>=created_at),
 CHECK(cancelled_at IS NULL OR cancelled_at>=created_at)
);
CREATE INDEX idx_price_announcement_dorm ON price_announcements(dorm_id,effective_from);

ALTER TABLE line_notifications
 ADD COLUMN announcement_id INT REFERENCES price_announcements ON DELETE RESTRICT,
 ADD COLUMN appointment_id INT,
 ADD COLUMN payment_id INT,
 ADD COLUMN payment_result verify_status_type;
ALTER TABLE line_notifications ADD CONSTRAINT fk_notification_payment
 FOREIGN KEY(bill_id,payment_id) REFERENCES payments(bill_id,payment_id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX uq_payment_result_notification ON line_notifications(payment_id)
 WHERE notification_type='payment';
ALTER TABLE line_notifications ADD CONSTRAINT fk_notification_appointment
 FOREIGN KEY(issue_id,appointment_id) REFERENCES issue_appointments(issue_id,appointment_id) ON DELETE RESTRICT;
DO $$ DECLARE c RECORD; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='line_notifications'::regclass
 AND contype='c' AND pg_get_constraintdef(oid) LIKE '%notification_type%' LOOP
 EXECUTE format('ALTER TABLE line_notifications DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE line_notifications ADD CONSTRAINT ck_notification_target CHECK(
 (notification_type='invoice' AND bill_id IS NOT NULL AND issue_id IS NULL AND announcement_id IS NULL AND appointment_id IS NULL AND payment_id IS NULL AND payment_result IS NULL)
 OR(notification_type='payment' AND bill_id IS NOT NULL AND payment_id IS NOT NULL
 AND payment_result IS NOT NULL AND payment_result IN ('verified','rejected')
 AND issue_id IS NULL AND announcement_id IS NULL AND appointment_id IS NULL)
 OR(notification_type='repair' AND issue_id IS NOT NULL AND appointment_id IS NOT NULL AND bill_id IS NULL AND announcement_id IS NULL AND payment_id IS NULL AND payment_result IS NULL)
 OR(notification_type='price_announcement' AND announcement_id IS NOT NULL AND bill_id IS NULL AND issue_id IS NULL AND appointment_id IS NULL AND payment_id IS NULL AND payment_result IS NULL));
CREATE INDEX idx_notification_announcement ON line_notifications(announcement_id);

COMMIT;
