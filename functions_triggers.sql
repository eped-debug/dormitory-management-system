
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

CREATE OR REPLACE TRIGGER trg_staff_registrations_updated_at
BEFORE UPDATE ON public.staff_registrations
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

CREATE OR REPLACE TRIGGER trg_issue_appointments_updated_at BEFORE UPDATE ON public.issue_appointments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER trg_price_announcements_updated_at BEFORE UPDATE ON public.price_announcements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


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
CREATE OR REPLACE TRIGGER trg_price_notice BEFORE INSERT OR UPDATE ON price_announcements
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
CREATE OR REPLACE TRIGGER trg_payment_notification BEFORE INSERT OR UPDATE ON line_notifications
FOR EACH ROW EXECUTE FUNCTION public.validate_payment_notification();

-- Notification recipient must match the bill's tenant (invoice) or the announcement's dorm (price_announcement).
create or replace function public.validate_notification_recipient()
returns trigger language plpgsql as $$
begin
  if new.notification_type = 'invoice' then
    if not exists (select 1 from bills b join tenancies ten on ten.tenancy_id = b.tenancy_id
                   where b.bill_id = new.bill_id and ten.tenant_id = new.tenant_id) then
      raise exception 'invoice notification must target the bill''s tenant';
    end if;
  elsif new.notification_type = 'price_announcement' then
    if not exists (select 1 from price_announcements pa join tenants t on t.dorm_id = pa.dorm_id
                   where pa.announcement_id = new.announcement_id and t.tenant_id = new.tenant_id) then
      raise exception 'Announcement notifications must be sent only to tenants within the same building.';
    end if;
  end if;
  return new;
end; $$;
create or replace trigger trg_notification_recipient
before insert or update on line_notifications
for each row execute function public.validate_notification_recipient();

create or replace function public.validate_staff_registration()
returns trigger language plpgsql as $$
declare candidate_role admin_role_type; 
begin
	select role into candidate_role from admins where admin_id=NEW.admin_id;
	if candidate_role is distinct from 'staff' then
	 raise exception 'Only staff accounts can submit a staff registration';
	end if;
	if tg_op='UPDATE' and new.admin_id is distinct from old.admin_id then
 	 raise exception 'Staff registration applicant must not be changed';
	end if;
	return new;
end; $$;
create or replace trigger trg_staff_registration_validate
before insert or update on staff_registrations
for each row execute function public.validate_staff_registration();

create or replace function public.validate_membership_admin()
returns trigger language plpgsql as $$
declare candidate_role admin_role_type;
begin 
	select role into candidate_role from admins where admin_id=new.admin_id;
	if candidate_role is distinct from 'staff' then
	 raise exception 'Only officer roles can be added.';
	end if;
	if tg_op='UPDATE' and new.admin_id is distinct from old.admin_id then
 	 raise exception 'Membership staff account must not be changed';
	end if;
return new;
end; $$;
create or replace trigger trg_membership_admin_validate
before insert or update on dorm_memberships
for each row execute function public.validate_membership_admin();
COMMIT;

