-- Updated for 32-table schema, 2026-10-20. Run after schema or timestamp migration.
BEGIN;
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 NEW.updated_at := statement_timestamp();
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_admins_updated_at
BEFORE UPDATE ON public.admins
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorms_updated_at
BEFORE UPDATE ON public.dorms
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorm_settings_updated_at
BEFORE UPDATE ON public.dorm_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_room_types_updated_at
BEFORE UPDATE ON public.room_types
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorm_memberships_updated_at
BEFORE UPDATE ON public.dorm_memberships
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_rooms_updated_at
BEFORE UPDATE ON public.rooms
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_tenants_updated_at
BEFORE UPDATE ON public.tenants
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_tenancies_updated_at
BEFORE UPDATE ON public.tenancies
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_tenant_registrations_updated_at
BEFORE UPDATE ON public.tenant_registrations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_room_equipment_updated_at
BEFORE UPDATE ON public.room_equipment
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorm_meter_permissions_updated_at
BEFORE UPDATE ON public.dorm_meter_permissions
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_meter_readings_updated_at
BEFORE UPDATE ON public.meter_readings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorm_charge_types_updated_at
BEFORE UPDATE ON public.dorm_charge_types
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_bills_updated_at
BEFORE UPDATE ON public.bills
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_bill_items_updated_at
BEFORE UPDATE ON public.bill_items
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_issues_updated_at
BEFORE UPDATE ON public.issues
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_line_oa_channels_updated_at
BEFORE UPDATE ON public.line_oa_channels
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_line_notifications_updated_at
BEFORE UPDATE ON public.line_notifications
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_dorm_document_requirements_updated_at
BEFORE UPDATE ON public.dorm_document_requirements
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_staff_invitations_updated_at
BEFORE UPDATE ON public.staff_invitations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_issue_appointments_updated_at BEFORE UPDATE ON public.issue_appointments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER trg_price_announcements_updated_at BEFORE UPDATE ON public.price_announcements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Snapshot settings at creation; later settings updates never rewrite old deadlines.
CREATE OR REPLACE FUNCTION public.snapshot_registration_hold()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE days_value INT;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT registration_hold_days INTO days_value FROM dorm_settings WHERE dorm_id=NEW.dorm_id FOR SHARE;
  IF days_value IS NULL THEN RAISE EXCEPTION 'Configure registration_hold_days for this dorm first'; END IF;
  NEW.hold_days_applied:=days_value;
  NEW.hold_expires_at:=NEW.created_at + days_value * interval '24 hours';
 ELSE
  IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.dorm_id IS DISTINCT FROM OLD.dorm_id
     OR NEW.hold_days_applied IS DISTINCT FROM OLD.hold_days_applied THEN
   RAISE EXCEPTION 'Registration creation context and applied settings are immutable';
  END IF;
  IF NEW.hold_expires_at IS DISTINCT FROM OLD.hold_expires_at
     AND NOT(OLD.status='pending' AND NEW.status='pending'
             AND OLD.hold_expires_at>statement_timestamp()
             AND NEW.hold_expires_at>OLD.hold_expires_at) THEN
   RAISE EXCEPTION 'Only a pending, unexpired reservation may be explicitly extended';
  END IF;
 END IF;
 IF NEW.status IN ('pending','approved') AND NEW.hold_expires_at<=statement_timestamp()
    AND (TG_OP='INSERT' OR OLD.status='pending') THEN
  RAISE EXCEPTION 'Reservation has expired; process expiry before proceeding';
 END IF;
 RETURN NEW;
END; $$;
CREATE or replace TRIGGER trg_registration_hold BEFORE INSERT OR UPDATE ON tenant_registrations
FOR EACH ROW EXECUTE FUNCTION public.snapshot_registration_hold();

CREATE OR REPLACE FUNCTION public.snapshot_invitation_validity()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE days_value INT;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT staff_invitation_valid_days INTO days_value FROM dorm_settings WHERE dorm_id=NEW.dorm_id FOR SHARE;
  IF days_value IS NULL THEN RAISE EXCEPTION 'Configure staff_invitation_valid_days for this dorm first'; END IF;
  NEW.validity_days_applied:=days_value;
  NEW.expires_at:=NEW.created_at + days_value * interval '24 hours';
 ELSE
  IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.dorm_id IS DISTINCT FROM OLD.dorm_id
     OR NEW.validity_days_applied IS DISTINCT FROM OLD.validity_days_applied
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
   RAISE EXCEPTION 'Revoke and reissue an invitation to change its expiry';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE or replace TRIGGER trg_invitation_validity BEFORE INSERT OR UPDATE ON staff_invitations
FOR EACH ROW EXECUTE FUNCTION public.snapshot_invitation_validity();

CREATE OR REPLACE FUNCTION public.snapshot_price_notice()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE days_value INT;
BEGIN
 IF TG_OP='UPDATE' AND OLD.published_at IS NOT NULL THEN
  IF NEW.dorm_id IS DISTINCT FROM OLD.dorm_id OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
     OR NEW.notice_days_applied IS DISTINCT FROM OLD.notice_days_applied
     OR NEW.published_at IS DISTINCT FROM OLD.published_at
     OR NEW.created_by_admin_id IS DISTINCT FROM OLD.created_by_admin_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
   RAISE EXCEPTION 'Published announcement content is immutable; create a new announcement';
  END IF;
 ELSIF NEW.status='published' THEN
  SELECT price_notice_days INTO days_value FROM dorm_settings WHERE dorm_id=NEW.dorm_id FOR SHARE;
  IF days_value IS NULL THEN RAISE EXCEPTION 'Configure dorm settings before publishing'; END IF;
  NEW.notice_days_applied:=days_value;
  NEW.published_at:=statement_timestamp();
 END IF;
 RETURN NEW;
END; $$;
CREATE or replace TRIGGER trg_price_notice BEFORE INSERT OR UPDATE ON price_announcements
FOR EACH ROW EXECUTE FUNCTION public.snapshot_price_notice();

-- Validate payment notification context and copy the actual reviewed result.
CREATE OR REPLACE FUNCTION public.validate_payment_notification()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE actual_result verify_status_type; recipient INT;
BEGIN
 IF NEW.notification_type='payment' THEN
  SELECT p.verify_status,t.tenant_id INTO actual_result,recipient
  FROM payments p JOIN bills b ON b.bill_id=p.bill_id
  JOIN tenancies t ON t.tenancy_id=b.tenancy_id
  WHERE p.payment_id=NEW.payment_id AND p.bill_id=NEW.bill_id;
  IF actual_result IS NULL OR actual_result NOT IN ('verified','rejected') OR recipient<>NEW.tenant_id THEN
   RAISE EXCEPTION 'Payment must be reviewed and notification must target its tenant';
  END IF;
  IF TG_OP='UPDATE' AND
    (NEW.payment_id IS DISTINCT FROM OLD.payment_id OR NEW.payment_result IS DISTINCT FROM OLD.payment_result
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.bill_id IS DISTINCT FROM OLD.bill_id) THEN
   RAISE EXCEPTION 'Payment notification identity/result must not be rewritten';
  END IF;
  NEW.payment_result:=actual_result;
 END IF;
 RETURN NEW;
END; $$;


create or replace function public.validate_notification_recipient()
returns trigger language plpgsql as $$
begin
	if new.notification_type = 'invoice' then
		if not exists (
			select 1
			from bills b
			join tenancies ten on ten.tenancy_id = b.tenancy_id
			where b.bill_id = new.bill_id
			  and ten.tenant_id = new.tenant_id
		) then raise exception 'invoice notification must target the bill''s tenant';
		end if;

	elsif new.notification_type = 'price_announcement' then
		if not exists (
			select 1
			from price_announcements pa
			join tenants t on t.dorm_id = pa.dorm_id
			where pa.announcement_id = new.announcement_id
			  and t.tenant_id = new.tenant_id
		) then
			raise exception 'Announcement notifications must be sent only to tenants within the same building.';
		end if;
	end if;
	return new;
end; $$;

create or replace trigger trg_notification_recipient
before insert or update on line_notifications
for each row execute function public.validate_notification_recipient();

CREATE or replace TRIGGER trg_payment_notification BEFORE INSERT OR UPDATE ON line_notifications
FOR EACH ROW EXECUTE FUNCTION public.validate_payment_notification();


-- Existing app integrity guards retained.
CREATE OR REPLACE FUNCTION dorm_guard_room_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM dorms WHERE dorm_id=NEW.dorm_id FOR UPDATE;
 IF (TG_OP='INSERT' OR NEW.dorm_id<>OLD.dorm_id) AND
    (SELECT count(*) FROM rooms WHERE dorm_id=NEW.dorm_id)>=80 THEN
  RAISE EXCEPTION 'A dorm may have no more than 80 rooms';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_room_limit BEFORE INSERT OR UPDATE OF dorm_id ON rooms
 FOR EACH ROW EXECUTE FUNCTION dorm_guard_room_limit();

CREATE OR REPLACE FUNCTION dorm_guard_stay() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.dorm_id IS NULL THEN SELECT dorm_id INTO NEW.dorm_id FROM tenants WHERE tenant_id=NEW.tenant_id; END IF;
 IF NOT EXISTS(SELECT 1 FROM tenants t JOIN rooms r ON r.dorm_id=t.dorm_id
               WHERE t.tenant_id=NEW.tenant_id AND r.room_id=NEW.room_id AND t.dorm_id=NEW.dorm_id) THEN
  RAISE EXCEPTION 'Tenant and room must belong to the same dorm';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_stay BEFORE INSERT OR UPDATE ON tenancies FOR EACH ROW EXECUTE FUNCTION dorm_guard_stay();

CREATE OR REPLACE FUNCTION dorm_guard_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM admins WHERE admin_id=NEW.admin_id AND role='staff') THEN
  RAISE EXCEPTION 'Only staff accounts may have a dorm membership';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_membership BEFORE INSERT OR UPDATE ON dorm_memberships FOR EACH ROW EXECUTE FUNCTION dorm_guard_membership();

CREATE OR REPLACE FUNCTION dorm_guard_reading() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM bill_items WHERE reading_id=OLD.reading_id) THEN
  RAISE EXCEPTION 'Billed meter readings are immutable';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM meter_photo_batches b JOIN rooms r ON r.dorm_id=b.dorm_id
  WHERE b.batch_id=NEW.batch_id AND r.room_id=NEW.room_id AND b.utility_type=NEW.utility_type
  AND b.billing_month=NEW.billing_month AND (b.room_id=NEW.room_id OR b.floor=r.floor)) THEN
  RAISE EXCEPTION 'Meter photo does not match this room, month or utility';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_reading BEFORE INSERT OR UPDATE ON meter_readings FOR EACH ROW EXECUTE FUNCTION dorm_guard_reading();


-- Preserve timestamp coverage for any updated_at tables absent from the team's explicit list.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT table_name FROM information_schema.columns c WHERE c.table_schema='public' AND c.column_name='updated_at'
 AND NOT EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=('public.'||quote_ident(c.table_name))::regclass AND g.tgfoid='public.set_updated_at'::regproc) LOOP
 EXECUTE format('CREATE OR REPLACE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', 'trg_'||t.table_name||'_updated_at', t.table_name);
 END LOOP; END $$;

COMMIT;
