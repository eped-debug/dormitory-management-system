-- Non-destructive upgrade from the previous 32-table application schema.
-- Run inside one transaction, followed by functions_triggers.sql.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.tenancies s LEFT JOIN public.tenants t USING(tenant_id)
           LEFT JOIN public.rooms r USING(room_id)
           WHERE t.tenant_id IS NULL OR r.room_id IS NULL OR t.dorm_id<>r.dorm_id) THEN
   RAISE EXCEPTION 'Migration stopped: existing tenancy crosses dorms or has a missing tenant/room';
 END IF;
END $$;

ALTER TABLE public.tenancies ADD COLUMN IF NOT EXISTS dorm_id INT;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.tenancies s JOIN public.rooms r USING(room_id)
           WHERE s.dorm_id IS NOT NULL AND s.dorm_id<>r.dorm_id) THEN
   RAISE EXCEPTION 'Migration stopped: existing tenancy dorm_id is inconsistent';
 END IF;
END $$;

-- Replace the old timestamp triggers, preserving original row timestamps on backfill.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT c.relname FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND g.tgname='touch_updated_at' LOOP
   EXECUTE format('DROP TRIGGER touch_updated_at ON public.%I',t.relname);
 END LOOP;
END $$;
UPDATE public.tenancies s SET dorm_id=r.dorm_id FROM public.rooms r WHERE r.room_id=s.room_id AND s.dorm_id IS NULL;
ALTER TABLE public.tenancies ALTER COLUMN dorm_id SET NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.tenancies'::regclass AND conname='tenancies_dorm_id_fkey') THEN
  ALTER TABLE public.tenancies ADD CONSTRAINT tenancies_dorm_id_fkey FOREIGN KEY(dorm_id) REFERENCES public.dorms(dorm_id) ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.tenancies'::regclass AND conname='tenancies_dorm_id_tenant_id_fkey') THEN
  ALTER TABLE public.tenancies ADD CONSTRAINT tenancies_dorm_id_tenant_id_fkey FOREIGN KEY(dorm_id,tenant_id) REFERENCES public.tenants(dorm_id,tenant_id) ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.tenancies'::regclass AND conname='tenancies_dorm_id_room_id_fkey') THEN
  ALTER TABLE public.tenancies ADD CONSTRAINT tenancies_dorm_id_room_id_fkey FOREIGN KEY(dorm_id,room_id) REFERENCES public.rooms(dorm_id,room_id) ON DELETE RESTRICT;
 END IF;
END $$;
ALTER TABLE public.tenancies DROP CONSTRAINT IF EXISTS tenancies_tenant_id_fkey;
ALTER TABLE public.tenancies DROP CONSTRAINT IF EXISTS tenancies_room_id_fkey;
ALTER TABLE public.issues DROP CONSTRAINT IF EXISTS ck_issue_event_times;
ALTER TABLE public.issues ADD CONSTRAINT ck_issue_event_times CHECK(
 (started_at IS NULL OR (started_at>=reported_at AND status IN ('in_progress','done','cancelled')))
 AND (cancelled_at IS NULL OR cancelled_at>=reported_at)
 AND (started_at IS NULL OR resolved_at IS NULL OR resolved_at>=started_at)
 AND (started_at IS NULL OR cancelled_at IS NULL OR cancelled_at>=started_at)
);
