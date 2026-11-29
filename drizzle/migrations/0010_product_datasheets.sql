CREATE TABLE public.product_datasheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid DEFAULT private.current_company_id() REFERENCES public.companies(id),
  user_id uuid DEFAULT auth.uid(),
  inventory_id uuid NOT NULL,
  file_path text NOT NULL,
  file_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_datasheets_inventory_idx ON public.product_datasheets(company_id, inventory_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_datasheets TO authenticated;
GRANT ALL ON public.product_datasheets TO service_role;
ALTER TABLE public.product_datasheets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Company manages datasheets" ON public.product_datasheets FOR ALL TO authenticated
  USING (company_id = private.current_company_id())
  WITH CHECK (company_id = private.current_company_id());

CREATE POLICY "Company read datasheet files" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'product-datasheets' AND (storage.foldername(name))[1] = (private.current_company_id())::text);
CREATE POLICY "Company upload datasheet files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-datasheets' AND (storage.foldername(name))[1] = (private.current_company_id())::text);
CREATE POLICY "Company delete datasheet files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'product-datasheets' AND (storage.foldername(name))[1] = (private.current_company_id())::text);