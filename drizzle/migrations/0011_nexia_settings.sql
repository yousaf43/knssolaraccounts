CREATE TABLE public.nexia_settings (
  company_id uuid PRIMARY KEY DEFAULT private.current_company_id(),
  write_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.nexia_settings TO authenticated;
GRANT ALL ON public.nexia_settings TO service_role;
ALTER TABLE public.nexia_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Company members read Nexia settings" ON public.nexia_settings FOR SELECT TO authenticated
  USING (company_id = private.current_company_id());
CREATE POLICY "Admins add Nexia settings" ON public.nexia_settings FOR INSERT TO authenticated
  WITH CHECK (company_id = private.current_company_id() AND private.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins change Nexia settings" ON public.nexia_settings FOR UPDATE TO authenticated
  USING (company_id = private.current_company_id() AND private.has_role(auth.uid(), 'admin'))
  WITH CHECK (company_id = private.current_company_id() AND private.has_role(auth.uid(), 'admin'));