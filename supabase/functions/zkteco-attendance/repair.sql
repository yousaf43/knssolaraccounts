BEGIN;
LOCK TABLE public.attendance_devices IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT serial FROM public.attendance_devices WHERE serial IS NOT NULL GROUP BY serial HAVING count(DISTINCT company_id) > 1) THEN
    RAISE EXCEPTION 'Multiple company claims for a serial require manual review';
  END IF;
END $$;
CREATE TEMP TABLE device_merge ON COMMIT DROP AS
SELECT id, first_value(id) OVER (
  PARTITION BY serial ORDER BY (company_id IS NOT NULL) DESC, created_at, id
) AS keep_id FROM public.attendance_devices WHERE serial IS NOT NULL;
UPDATE public.attendance_punches p SET device_id=m.keep_id
FROM device_merge m WHERE p.device_id=m.id AND m.id<>m.keep_id;
UPDATE public.attendance_devices d SET last_seen_at=s.seen
FROM (SELECT m.keep_id,max(d.last_seen_at) seen FROM device_merge m JOIN public.attendance_devices d ON d.id=m.id GROUP BY m.keep_id) s
WHERE d.id=s.keep_id;
DELETE FROM public.attendance_devices d USING device_merge m WHERE d.id=m.id AND m.id<>m.keep_id;
CREATE UNIQUE INDEX IF NOT EXISTS attendance_devices_serial_unique ON public.attendance_devices(serial);
ALTER TABLE public.attendance_devices ADD COLUMN IF NOT EXISTS last_log_request_at timestamptz;
COMMIT;