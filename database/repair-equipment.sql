-- Application additions agreed for equipment-based repairs. No equipment catalog or fixed seed list.
ALTER TABLE room_equipment ADD COLUMN category_name VARCHAR(100),ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true,ADD COLUMN is_repairable BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE room_equipment ADD CONSTRAINT ck_equipment_category CHECK(category_name IS NULL OR length(btrim(category_name))>0),ADD CONSTRAINT uq_equipment_room_id UNIQUE(room_id,room_equipment_id);
ALTER TABLE issues ADD COLUMN room_equipment_id INT,ADD COLUMN equipment_name_snapshot VARCHAR(150),ADD COLUMN equipment_category_snapshot VARCHAR(100),ADD COLUMN after_image_url TEXT;
ALTER TABLE issues ADD CONSTRAINT fk_issue_room_equipment FOREIGN KEY(room_id,room_equipment_id) REFERENCES room_equipment(room_id,room_equipment_id) ON DELETE RESTRICT;
CREATE INDEX idx_issue_equipment ON issues(room_equipment_id);
CREATE OR REPLACE FUNCTION validate_equipment_repair() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE e room_equipment%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.room_equipment_id IS NULL OR NEW.image_url IS NULL OR btrim(NEW.image_url)='' THEN RAISE EXCEPTION 'Choose one room equipment and attach a before-repair photo'; END IF;
  SELECT * INTO e FROM room_equipment WHERE room_equipment_id=NEW.room_equipment_id AND room_id=NEW.room_id AND is_active AND is_repairable AND category_name IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Equipment does not belong to this room or has no category'; END IF;
  NEW.equipment_name_snapshot:=e.equipment_name;NEW.equipment_category_snapshot:=e.category_name;
 ELSE
  IF NEW.room_equipment_id IS DISTINCT FROM OLD.room_equipment_id OR NEW.equipment_name_snapshot IS DISTINCT FROM OLD.equipment_name_snapshot OR NEW.equipment_category_snapshot IS DISTINCT FROM OLD.equipment_category_snapshot OR NEW.image_url IS DISTINCT FROM OLD.image_url THEN RAISE EXCEPTION 'Repair equipment and before-photo history are immutable';END IF;
 END IF;
 IF NEW.status='done' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status) AND (NEW.after_image_url IS NULL OR btrim(NEW.after_image_url)='') THEN RAISE EXCEPTION 'Attach an after-repair photo before completing';END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER trg_equipment_repair BEFORE INSERT OR UPDATE ON issues FOR EACH ROW EXECUTE FUNCTION validate_equipment_repair();

-- Protect the agreed date-of-move-in tariff rule against retroactive edits.
CREATE OR REPLACE FUNCTION protect_occupied_tariff() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE type_id INT; cutoff DATE;
BEGIN
 type_id:=CASE WHEN TG_OP='DELETE' THEN OLD.room_type_id ELSE NEW.room_type_id END;
 cutoff:=CASE WHEN TG_OP='INSERT' THEN NEW.effective_from WHEN TG_OP='DELETE' THEN OLD.effective_from ELSE LEAST(OLD.effective_from,NEW.effective_from) END;
 PERFORM 1 FROM room_types WHERE room_type_id=type_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM tenancies s JOIN rooms r USING(room_id) WHERE r.room_type_id=type_id AND s.started_at>=cutoff) THEN RAISE EXCEPTION 'Tariff change would rewrite the rate of an existing stay';END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END;$$;
CREATE TRIGGER trg_protect_occupied_tariff BEFORE INSERT OR UPDATE OR DELETE ON room_type_prices FOR EACH ROW EXECUTE FUNCTION protect_occupied_tariff();
