-- Expand the existing dorm_settings invoice_send_day constraint without changing stored values.
BEGIN;
LOCK TABLE public.dorm_settings IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.dorm_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%invoice_send_day%'
  LOOP
    EXECUTE format('ALTER TABLE public.dorm_settings DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.dorm_settings
  ADD CONSTRAINT dorm_settings_invoice_send_day_check
  CHECK (invoice_send_day BETWEEN 1 AND 31);
COMMIT;
