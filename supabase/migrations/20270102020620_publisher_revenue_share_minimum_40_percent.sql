ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS publisher_share_pct numeric(5,2) NOT NULL DEFAULT 40;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.courses'::regclass
      AND conname = 'courses_publisher_share_pct_check'
  ) THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_publisher_share_pct_check
      CHECK (publisher_share_pct >= 40 AND publisher_share_pct <= 100);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.instructor_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.payments(id) ON DELETE RESTRICT,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  instructor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount > 0),
  share_percent numeric(5,2) NOT NULL CHECK (share_percent >= 40 AND share_percent <= 100),
  amount_owed numeric(12,2) NOT NULL CHECK (amount_owed >= 0),
  payout_status text NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending','paid')),
  payout_reference text,
  paid_at timestamptz,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instructor_earnings_paid_fields_check
    CHECK ((payout_status = 'pending' AND paid_at IS NULL) OR (payout_status = 'paid' AND paid_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS instructor_earnings_instructor_status_idx
  ON public.instructor_earnings(instructor_id, payout_status, created_at DESC);
CREATE INDEX IF NOT EXISTS instructor_earnings_course_idx
  ON public.instructor_earnings(course_id);

ALTER TABLE public.instructor_earnings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS instructor_earnings_admin_all ON public.instructor_earnings;
CREATE POLICY instructor_earnings_admin_all
  ON public.instructor_earnings FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS instructor_earnings_owner_read ON public.instructor_earnings;
CREATE POLICY instructor_earnings_owner_read
  ON public.instructor_earnings FOR SELECT TO authenticated
  USING (instructor_id = (SELECT auth.uid()));

GRANT SELECT, UPDATE ON public.instructor_earnings TO authenticated;

CREATE OR REPLACE FUNCTION public.create_course_instructor_earnings(p_course_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.instructor_earnings
    (payment_id, course_id, instructor_id, gross_amount, share_percent, amount_owed)
  SELECT p.id, p.course_id, c.instructor_id, p.amount, c.publisher_share_pct,
         round(p.amount * c.publisher_share_pct / 100.0, 2)
  FROM public.payments p
  JOIN public.courses c ON c.id = p.course_id
  WHERE p.course_id = p_course_id AND p.status = 'approved' AND c.instructor_id IS NOT NULL
  ON CONFLICT (payment_id) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.create_course_instructor_earnings(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.handle_approved_payment_publisher_share()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    PERFORM public.create_course_instructor_earnings(NEW.course_id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_approved_payment_publisher_share() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payments_create_instructor_earning ON public.payments;
CREATE TRIGGER payments_create_instructor_earning
AFTER INSERT OR UPDATE OF status ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.handle_approved_payment_publisher_share();

CREATE OR REPLACE FUNCTION public.handle_course_publisher_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.instructor_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.instructor_id IS DISTINCT FROM NEW.instructor_id
          OR OLD.publisher_share_pct IS DISTINCT FROM NEW.publisher_share_pct) THEN
    PERFORM public.create_course_instructor_earnings(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_course_publisher_assignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS courses_backfill_instructor_earnings ON public.courses;
CREATE TRIGGER courses_backfill_instructor_earnings
AFTER INSERT OR UPDATE OF instructor_id, publisher_share_pct ON public.courses
FOR EACH ROW EXECUTE FUNCTION public.handle_course_publisher_assignment();
