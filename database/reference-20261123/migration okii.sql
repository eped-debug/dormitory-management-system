begin;

DROP TABLE IF EXISTS public.staff_invitation_permissions;
DROP TABLE IF EXISTS public.staff_invitations;
DROP FUNCTION IF EXISTS public.snapshot_invitation_validity();
DROP TYPE IF EXISTS staff_invitation_status_type;
ALTER TABLE public.dorm_settings DROP COLUMN IF EXISTS staff_invitation_valid_days;

DO $$
DECLARE c RECORD;
BEGIN
 IF EXISTS (SELECT 1 FROM public.dorm_settings WHERE invoice_send_day > 28) THEN
  RAISE EXCEPTION 'dorm_settings has invoice_send_day > 28; change those rows first';
 END IF;
 FOR c IN SELECT conname FROM pg_constraint
          WHERE conrelid='public.dorm_settings'::regclass AND contype='c'
            AND pg_get_constraintdef(oid) LIKE '%invoice_send_day%' LOOP
  EXECUTE format('ALTER TABLE public.dorm_settings DROP CONSTRAINT %I', c.conname);
 END LOOP;
END $$;
ALTER TABLE public.dorm_settings
 ADD CONSTRAINT dorm_settings_invoice_send_day_check CHECK(invoice_send_day BETWEEN 1 AND 28);

ALTER TABLE public.dorm_settings
 ADD COLUMN IF NOT EXISTS payment_due_days INT NOT NULL DEFAULT 10 CHECK(payment_due_days>=0);

DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid='public.dorm_memberships'::regclass
                  AND conname='dorm_memberships_membership_id_dorm_id_admin_id_key') THEN
  ALTER TABLE public.dorm_memberships
   ADD CONSTRAINT dorm_memberships_membership_id_dorm_id_admin_id_key UNIQUE(membership_id, dorm_id, admin_id);
 END IF;
END $$;

-- ตารางคำขอเจ้าหน้าที่ คล้ายๆกับ ตารางคำขอผู้เช่า -- 
CREATE TABLE IF NOT EXISTS staff_registrations (
 registration_id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 dorm_id int null references dorms ON DELETE RESTRICT,
 membership_id int null references dorm_memberships ON DELETE RESTRICT,
 admin_id int not null references admins ON DELETE RESTRICT,
 status registration_status_type not null DEFAULT 'pending',
 reviewed_by_admin_id INT REFERENCES admins ON DELETE RESTRICT,
 reviewed_at TIMESTAMPTZ,
 review_note TEXT,
 cancelled_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(membership_id, dorm_id, admin_id) REFERENCES dorm_memberships(membership_id, dorm_id, admin_id) ON DELETE RESTRICT,
 CONSTRAINT ck_staff_registration_state CHECK(
  (status='pending'
    AND dorm_id IS NULL AND membership_id IS NULL
    AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL AND cancelled_at IS NULL)
  OR (status='approved'
    AND dorm_id IS NOT NULL AND membership_id IS NOT NULL
    AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND cancelled_at IS NULL)
  OR (status='rejected'
    AND dorm_id IS NOT NULL AND membership_id IS NULL
    AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL AND cancelled_at IS NULL
    AND review_note IS NOT NULL AND length(btrim(review_note))>0)
  OR (status='cancelled'
    AND dorm_id IS NULL AND membership_id IS NULL
    AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL
    AND cancelled_at IS NOT NULL AND cancelled_at>=created_at)
 ),
 CHECK(reviewed_at IS NULL OR reviewed_at>=created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_staff_registration ON staff_registrations(admin_id) WHERE status='pending';
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_registration_membership ON staff_registrations(membership_id);
CREATE INDEX IF NOT EXISTS idx_staff_registration_queue ON staff_registrations(status,created_at);

DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.tenant_registrations WHERE tenancy_id IS NOT NULL
            GROUP BY tenancy_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'tenant_registrations has duplicate tenancy_id; fix those rows first';
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_registration_tenancy ON public.tenant_registrations(tenancy_id);

commit;