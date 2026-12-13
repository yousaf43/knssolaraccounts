-- Reusable samples are separate from sales quotations so they never enter sales reports.
-- Cloud uses private.current_company_id; independent hosting uses public.current_company_id.
CREATE TABLE IF NOT EXISTS public.quotation_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  name text NOT NULL,
  project_name text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  tax numeric NOT NULL DEFAULT 0,
  discount numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotation_samples TO authenticated;
GRANT ALL ON public.quotation_samples TO service_role;
REVOKE ALL ON public.quotation_samples FROM anon;
ALTER TABLE public.quotation_samples ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS quotation_samples_company_created_idx ON public.quotation_samples (company_id, created_at DESC);
DO $$
DECLARE helper text;
BEGIN
  helper := CASE WHEN to_regprocedure('private.current_company_id()') IS NOT NULL THEN 'private.current_company_id()' ELSE 'public.current_company_id()' END;
  EXECUTE 'ALTER TABLE public.quotation_samples ALTER COLUMN company_id SET DEFAULT ' || helper;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'quotation_samples' AND policyname = 'Company members manage quotation samples') THEN
    EXECUTE 'CREATE POLICY "Company members manage quotation samples" ON public.quotation_samples FOR ALL TO authenticated USING (company_id = (select ' || helper || ')) WITH CHECK (company_id = (select ' || helper || '))';
  END IF;
END $$;
DROP TRIGGER IF EXISTS update_quotation_samples_updated_at ON public.quotation_samples;
CREATE TRIGGER update_quotation_samples_updated_at BEFORE UPDATE ON public.quotation_samples
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS discount numeric NOT NULL DEFAULT 0;
NOTIFY pgrst, 'reload schema';
