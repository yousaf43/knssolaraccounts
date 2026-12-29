-- Install on the existing independent backend, using the existing company-bound queue.
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS cash_given_to text;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS nominal_account text;
DO $$ DECLARE target text; BEGIN
  FOREACH target IN ARRAY ARRAY['expenses', 'ledger_entries', 'accounts'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS report_sheet_changed ON public.%I', target);
    EXECUTE format('CREATE TRIGGER report_sheet_changed AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.mark_report_sheet_changed()', target);
  END LOOP;
END $$;