-- Companion guards for schema.sql. Apply only after the supplied fresh schema.
BEGIN;
CREATE OR REPLACE FUNCTION dorm_guard_room_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM dorms WHERE dorm_id=NEW.dorm_id FOR UPDATE;
 IF (TG_OP='INSERT' OR NEW.dorm_id<>OLD.dorm_id) AND
    (SELECT count(*) FROM rooms WHERE dorm_id=NEW.dorm_id)>=80 THEN
  RAISE EXCEPTION 'A dorm may have no more than 80 rooms';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_room_limit BEFORE INSERT OR UPDATE OF dorm_id ON rooms
 FOR EACH ROW EXECUTE FUNCTION dorm_guard_room_limit();

CREATE OR REPLACE FUNCTION dorm_guard_stay() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM tenants t JOIN rooms r ON r.dorm_id=t.dorm_id
               WHERE t.tenant_id=NEW.tenant_id AND r.room_id=NEW.room_id) THEN
  RAISE EXCEPTION 'Tenant and room must belong to the same dorm';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_stay BEFORE INSERT OR UPDATE ON tenancies FOR EACH ROW EXECUTE FUNCTION dorm_guard_stay();

CREATE OR REPLACE FUNCTION dorm_guard_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM admins WHERE admin_id=NEW.admin_id AND role='staff') THEN
  RAISE EXCEPTION 'Only staff accounts may have a dorm membership';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_membership BEFORE INSERT OR UPDATE ON dorm_memberships FOR EACH ROW EXECUTE FUNCTION dorm_guard_membership();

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
CREATE TRIGGER guard_reading BEFORE INSERT OR UPDATE ON meter_readings FOR EACH ROW EXECUTE FUNCTION dorm_guard_reading();

CREATE OR REPLACE FUNCTION dorm_touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT table_name FROM information_schema.columns
  WHERE table_schema='public' AND column_name='updated_at' LOOP
  EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION dorm_touch_updated_at()',t.table_name);
 END LOOP;
END $$;
COMMIT;
