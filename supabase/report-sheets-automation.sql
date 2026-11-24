-- Install on the independent live backend; configure its one company separately.
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.report_sheet_sync_state (
  company_id uuid PRIMARY KEY,
  endpoint text NOT NULL,
  webhook_token text NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  synced_revision bigint NOT NULL DEFAULT 0,
  lease_id uuid,
  lease_until timestamptz,
  last_synced_at timestamptz,
  last_error text
);
REVOKE ALL ON public.report_sheet_sync_state FROM anon, authenticated;
GRANT ALL ON public.report_sheet_sync_state TO service_role;
ALTER TABLE public.report_sheet_sync_state ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.wake_report_sheet_sync(p_company uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE state public.report_sheet_sync_state;
BEGIN
  UPDATE public.report_sheet_sync_state
  SET lease_id = gen_random_uuid(), lease_until = now() + interval '120 seconds'
  WHERE company_id = p_company AND revision > synced_revision
    AND (lease_until IS NULL OR lease_until < now())
  RETURNING * INTO state;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM net.http_post(
    url := state.endpoint,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sheet-webhook', state.webhook_token),
    body := jsonb_build_object('action', 'auto-sync', 'lease', state.lease_id),
    timeout_milliseconds := 120000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.wake_report_sheet_sync(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wake_report_sheet_sync(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.request_report_sheet_sync(p_company uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE requested bigint;
BEGIN
  UPDATE public.report_sheet_sync_state SET revision = revision + 1
  WHERE company_id = p_company RETURNING revision INTO requested;
  PERFORM public.wake_report_sheet_sync(p_company);
  RETURN requested;
END;
$$;
REVOKE ALL ON FUNCTION public.request_report_sheet_sync(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_report_sheet_sync(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mark_report_sheet_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE companies uuid[]; company uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN companies := ARRAY[OLD.company_id];
  ELSIF TG_OP = 'INSERT' THEN companies := ARRAY[NEW.company_id];
  ELSE companies := ARRAY[OLD.company_id, NEW.company_id]; END IF;
  FOR company IN SELECT DISTINCT unnest(companies) LOOP
    UPDATE public.report_sheet_sync_state SET revision = revision + 1 WHERE company_id = company;
    PERFORM public.wake_report_sheet_sync(company);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_report_sheet_changed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_report_sheet_changed() TO service_role;

CREATE OR REPLACE FUNCTION public.report_sheet_revision(p_company uuid, p_lease uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE current_revision bigint;
BEGIN
  UPDATE public.report_sheet_sync_state SET lease_until = now() + interval '120 seconds'
  WHERE company_id = p_company AND lease_id = p_lease RETURNING revision INTO current_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sheet sync lease expired'; END IF;
  RETURN current_revision;
END;
$$;
REVOKE ALL ON FUNCTION public.report_sheet_revision(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_sheet_revision(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_report_sheet_sync(p_company uuid, p_lease uuid, p_revision bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE finished boolean;
BEGIN
  UPDATE public.report_sheet_sync_state
  SET synced_revision = p_revision, last_synced_at = now(), last_error = NULL,
    lease_id = CASE WHEN revision = p_revision THEN NULL ELSE lease_id END,
    lease_until = CASE WHEN revision = p_revision THEN NULL ELSE lease_until END
  WHERE company_id = p_company AND lease_id = p_lease
  RETURNING revision = p_revision INTO finished;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sheet sync lease expired'; END IF;
  RETURN finished;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_report_sheet_sync(uuid, uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_report_sheet_sync(uuid, uuid, bigint) TO service_role;

DO $$ DECLARE target text; BEGIN
  FOREACH target IN ARRAY ARRAY['invoices', 'receipts', 'inventory'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS report_sheet_changed ON public.%I', target);
    EXECUTE format('CREATE TRIGGER report_sheet_changed AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.mark_report_sheet_changed()', target);
  END LOOP;
END $$;