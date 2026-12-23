import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { writeAttendanceSheet } from "./sheet.ts";
import { recoveryCommand, recoveryDue } from "./recovery.ts";

// Local timezone offset used by the biometric device (Pakistan = UTC+5)
const TZ_OFFSET = "+05:00";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

type Punch = { deviceUserId: string; time: string; type?: string; raw?: string };

const txt = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...corsHeaders, "Content-Type": "text/plain" } });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Normalise "2026-09-10 09:03:12" / ISO strings into { iso, date } using the device timezone. */
function parsePunchTime(value: string): { iso: string; date: string } | null {
  const v = (value || "").trim().replace("T", " ");
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})[ ]?(\d{2})?:?(\d{2})?:?(\d{2})?/);
  if (!m) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return null;
    return { iso: d.toISOString(), date: d.toISOString().slice(0, 10) };
  }
  const [, y, mo, da, hh = "00", mi = "00", ss = "00"] = m;
  const iso = new Date(`${y}-${mo}-${da}T${hh}:${mi}:${ss}${TZ_OFFSET}`).toISOString();
  return { iso, date: `${y}-${mo}-${da}` };
}

async function findDevice(apiKey?: string | null, serial?: string | null) {
  if (apiKey) {
    const { data, error } = await admin.from("attendance_devices").select("*").eq("api_key", apiKey).maybeSingle();
    if (error) throw new Error(`Device lookup failed: ${error.message}`);
    return data;
  }
  if (serial) {
    const { data, error } = await admin.from("attendance_devices").select("*").eq("serial", serial).maybeSingle();
    if (error) throw new Error(`Device lookup failed: ${error.message}`);
    if (data) return data;
  }
  return null;
}

type Employee = { id: string; name: string; code: string | null; biometric_id: string | null };

const makeMatcher = (employees: Employee[] | null) => (deviceUserId: string) =>
  (employees || []).find(
    (e) =>
      (e.biometric_id && String(e.biometric_id).trim() === deviceUserId) ||
      (e.code && String(e.code).trim() === deviceUserId),
  ) || null;

/** Rebuild the daily attendance rows for every affected "deviceUserId|date" key. */
async function rebuildDays(
  device: Record<string, unknown>,
  employees: Employee[] | null,
  touched: Set<string>,
) {
  const companyId = device.company_id as string | null;
  const matchEmployee = makeMatcher(employees);
  let days = 0;
  for (const key of touched) {
    const [deviceUserId, date] = key.split("|");
    const { data: dayPunches, error: punchError } = await admin
      .from("attendance_punches")
      .select("punch_time")
      .eq("company_id", companyId)
      .eq("device_user_id", deviceUserId)
      .eq("punch_date", date)
      .order("punch_time", { ascending: true });
    if (punchError) throw new Error(punchError.message);
    if (!dayPunches || dayPunches.length === 0) continue;

    const local = (t: string) =>
      new Date(new Date(t).getTime() + 5 * 3600 * 1000).toISOString().slice(11, 16);
    const first = dayPunches[0].punch_time as string;
    const last = dayPunches[dayPunches.length - 1].punch_time as string;
    // A punch at/after 12:00 counts as a check-out, never as a check-in.
    const CUTOFF = "12:00";
    const firstLocal = local(first);
    const lastLocal = local(last);
    const checkIn = firstLocal < CUTOFF ? firstLocal : "";
    const checkOut = dayPunches.length > 1 ? lastLocal : (firstLocal >= CUTOFF ? firstLocal : "");
    const hours = checkIn && checkOut
      ? Math.max(0, Math.round(((new Date(last).getTime() - new Date(first).getTime()) / 3600000) * 100) / 100)
      : 0;

    const emp = matchEmployee(deviceUserId);
    const employeeName = emp?.name || `Device ID ${deviceUserId}`;

    let query = admin.from("attendance").select("id").eq("company_id", companyId).eq("date", date);
    query = emp?.id ? query.eq("employee_id", emp.id) : query.eq("employee_name", employeeName);
    // Legacy daily duplicates must not abort a replay before today's punches are rebuilt.
    const { data: existing, error: lookupError } = await query;
    if (lookupError) throw new Error(lookupError.message);

    const payload = {
      company_id: companyId,
      user_id: device.user_id ?? null,
      employee_id: emp?.id ?? null,
      employee_name: employeeName,
      date,
      check_in: checkIn,
      check_out: checkOut,
      status: "present",
      hours,
      notes: "Biometric device",
    };
    const { error: writeError } = existing?.length
      ? await admin.from("attendance").update(payload).in("id", existing.map(row => row.id))
      : await admin.from("attendance").insert(payload);
    if (writeError) throw new Error(writeError.message);
    days++;
  }
  return days;
}

/** Insert punches, map them to employees and rebuild the daily attendance rows. */
async function ingest(device: Record<string, unknown>, punches: Punch[], source: string) {
  const companyId = device.company_id as string | null;
  const { data: employees } = await admin
    .from("employees")
    .select("id,name,code,biometric_id")
    .eq("company_id", companyId);
  const matchEmployee = makeMatcher(employees as Employee[] | null);

  const rows = [];
  const touched = new Set<string>();
  for (const p of punches) {
    const parsed = parsePunchTime(p.time);
    const deviceUserId = String(p.deviceUserId || "").trim();
    if (!parsed || !deviceUserId) continue;
    const emp = matchEmployee(deviceUserId);
    rows.push({
      company_id: companyId,
      device_id: device.id,
      device_user_id: deviceUserId,
      employee_id: emp?.id ?? null,
      employee_name: emp?.name ?? null,
      punch_time: parsed.iso,
      punch_date: parsed.date,
      punch_type: p.type || null,
      source,
      raw: p.raw || null,
    });
    touched.add(`${deviceUserId}|${parsed.date}`);
  }
  if (rows.length === 0) return { inserted: 0, days: 0 };

  const { error: saveError } = await admin.from("attendance_punches").upsert(rows, {
    onConflict: "company_id,device_user_id,punch_time",
    ignoreDuplicates: true,
  });
  // Never tell the machine "OK" for punches that were not stored; it resends after an error.
  if (saveError) throw new Error(`Could not save punches: ${saveError.message}`);

  const days = await rebuildDays(device, employees as Employee[] | null, touched);
  return { inserted: rows.length, days };
}

/** Re-apply employee mapping to punches already stored, then rebuild attendance. */
async function remap(device: Record<string, unknown>) {
  const companyId = device.company_id as string | null;
  const { data: employees } = await admin
    .from("employees")
    .select("id,name,code,biometric_id")
    .eq("company_id", companyId);
  const matchEmployee = makeMatcher(employees as Employee[] | null);

  const { data: punches } = await admin
    .from("attendance_punches")
    .select("device_user_id,punch_date")
    .eq("company_id", companyId)
    .limit(20000);

  const touched = new Set<string>();
  const ids = new Set<string>();
  for (const p of punches || []) {
    const uid = String(p.device_user_id).trim();
    ids.add(uid);
    touched.add(`${uid}|${p.punch_date}`);
  }

  let matched = 0;
  for (const uid of ids) {
    const emp = matchEmployee(uid);
    await admin
      .from("attendance_punches")
      .update({ employee_id: emp?.id ?? null, employee_name: emp?.name ?? null })
      .eq("company_id", companyId)
      .eq("device_user_id", uid);
    if (emp) matched++;
  }

  const days = await rebuildDays(device, employees as Employee[] | null, touched);
  return { matchedIds: matched, days };
}

/** Daily attendance goes to the Google Sheet only on the backend bound to that company. Never blocks the device. */
async function syncAttendanceSheet(companyId: string | null) {
  const gatewayKey = Deno.env.get("LOVABLE_API_KEY");
  const connectionKey = Deno.env.get("GOOGLE_SHEETS_API_KEY");
  const boundCompany = Deno.env.get("GOOGLE_SHEETS_COMPANY_ID");
  if (!gatewayKey || !connectionKey || !boundCompany || companyId !== boundCompany) return;
  try {
    const records = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.from("attendance")
        .select("id,employee_name,date,check_in,check_out,status")
        .eq("company_id", companyId).order("id").range(offset, offset + 999);
      if (error) throw new Error(error.message);
      records.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    await writeAttendanceSheet(records, gatewayKey, connectionKey);
  } catch (e) {
    console.error("attendance sheet sync failed", e);
  }
}
const inBackground = (work: Promise<unknown>) => {
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(work);
  return runtime?.waitUntil ? Promise.resolve() : work;
};

/** Durable recovery claim: edge restarts cannot cause repeated full log requests. */
async function resendCommand(device: Record<string, unknown>): Promise<string | null> {
  const id = String(device.id);
  const now = Date.now();
  const previous = device.last_log_request_at as string | null;
  if (!device.company_id || !recoveryDue(previous, device.last_seen_at as string | null, now)) return null;
  let claim = admin.from("attendance_devices").update({ last_log_request_at: new Date(now).toISOString() }).eq("id", id);
  claim = previous ? claim.eq("last_log_request_at", previous) : claim.is("last_log_request_at", null);
  const { data: claimed, error: claimError } = await claim.select("id");
  if (claimError) throw new Error(claimError.message);
  if (!claimed?.length) return null;
  const { data, error } = await admin.from("attendance_punches").select("punch_time")
    .eq("company_id", device.company_id).eq("device_id", id)
    .order("punch_time", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return recoveryCommand(data?.punch_time ?? null, now);
}

/** Copy the day's punches + attendance rows to the user's own database (Hostinger site). Never blocks the device. */
async function mirrorToExternal(companyId: string, serial: string, dates: string[]) {
  const url = Deno.env.get("EXTERNAL_DATABASE_CONNECTION_URL");
  if (!url || !companyId || dates.length === 0) return;
  let sql: any;
  try {
    const { default: postgres } = await import("npm:postgres@3.4.4");
    sql = postgres(url, { max: 1, prepare: false, connect_timeout: 10 });
    const { data: punches } = await admin.from("attendance_punches")
      .select("id,company_id,device_user_id,employee_id,employee_name,punch_time,punch_date,punch_type,source,raw,created_at")
      .eq("company_id", companyId).in("punch_date", dates);
    const { data: att } = await admin.from("attendance")
      .select("id,user_id,company_id,employee_id,employee_name,date,check_in,check_out,status,hours,notes,created_at,updated_at")
      .eq("company_id", companyId).in("date", dates);
    const [dev] = await sql`select id from attendance_devices where serial = ${serial} limit 1`;
    for (const p of punches ?? []) {
      await sql`insert into attendance_punches (id,company_id,device_id,device_user_id,employee_id,employee_name,punch_time,punch_date,punch_type,source,raw,created_at)
        values (${p.id},${p.company_id},${dev?.id ?? null},${p.device_user_id},
          (select id from employees where id = ${p.employee_id}),${p.employee_name},${p.punch_time},${p.punch_date},${p.punch_type},${p.source},${p.raw},${p.created_at})
        on conflict do nothing`;
    }
    for (const a of att ?? []) {
      await sql`insert into attendance (id,user_id,company_id,employee_id,employee_name,date,check_in,check_out,status,hours,notes,created_at,updated_at)
        values (${a.id},${a.user_id},${a.company_id},(select id from employees where id = ${a.employee_id}),${a.employee_name},${a.date},${a.check_in},${a.check_out},${a.status},${a.hours},${a.notes},${a.created_at},${a.updated_at})
        on conflict (id) do update set check_in=excluded.check_in, check_out=excluded.check_out, status=excluded.status, hours=excluded.hours, updated_at=excluded.updated_at`;
    }
  } catch (e) {
    console.error("mirrorToExternal failed", e);
  } finally {
    await sql?.end({ timeout: 2 }).catch(() => {});
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const path = url.pathname;
  const serial = url.searchParams.get("SN") || req.headers.get("sn") || url.searchParams.get("sn");
  const apiKey = req.headers.get("x-api-key") || url.searchParams.get("key");

  try {
    // ---- ZKTeco ADMS / push protocol (device talks to us directly, no helper app) ----
    if (path.includes("/iclock/")) {
      let device = await findDevice(apiKey, serial);

      // Unknown machine: self-register it so the user only has to approve it in the app.
      if (!device && serial) {
        const { data: created } = await admin
          .from("attendance_devices")
          .upsert({
            name: `ZKTeco ${serial}`,
            serial,
            api_key: crypto.randomUUID().replace(/-/g, ""),
            last_seen_at: new Date().toISOString(),
          }, { onConflict: "serial", ignoreDuplicates: true })
          .select()
          .maybeSingle();
        device = created ?? (await findDevice(null, serial));
      }
      if (!device) return txt("Device not registered", 401);
      await admin.from("attendance_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);

      if (path.includes("cdata") && req.method === "GET") {
        return txt(
          `GET OPTION FROM: ${serial ?? ""}\nStamp=0\nOpStamp=0\nErrorDelay=30\nDelay=10\nTransTimes=00:00;12:00\nTransInterval=1\nTransFlag=1111000000\nRealtime=1\nEncrypt=0\nServerVer=2.4.1\nTimeZone=5\n`,
        );
      }
      if (path.includes("getrequest")) return txt((await resendCommand(device)) || "OK");
      if (path.includes("devicecmd")) return txt("OK");
      if (path.includes("ping") || path.includes("registry")) return txt("OK");

      // Not linked to a company yet — accept the traffic so the machine keeps talking to us.
      if (!device.company_id) return txt("Device awaiting company approval", 503);

      if (path.includes("cdata") && req.method === "POST") {
        const table = (url.searchParams.get("table") || "ATTLOG").toUpperCase();
        const body = await req.text();
        if (table !== "ATTLOG") return txt(`OK: 0`);
        const punches: Punch[] = body
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const parts = line.split(/\t|\s{2,}/).filter(Boolean);
            const deviceUserId = parts[0] || "";
            const time = parts[1] && parts[2] && /^\d{2}:/.test(parts[2]) ? `${parts[1]} ${parts[2]}` : parts[1] || "";
            return { deviceUserId, time, type: parts[3] || "", raw: line };
          });
        const res = await ingest(device, punches, "device");
        const dates = [...new Set(punches.map((p) => parsePunchTime(p.time)?.date).filter(Boolean) as string[])];
        await mirrorToExternal(device.company_id as string, serial ?? (device.serial as string), dates);
        await inBackground(syncAttendanceSheet(device.company_id as string));
        return txt(`OK: ${res.inserted}`);
      }
      return txt("OK");
    }

    // ---- JSON API (helper program / manual upload) ----
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (!apiKey) return json({ error: "Device key required" }, 401);
    const device = await findDevice(apiKey, null);
    if (!device) return json({ error: "Invalid device key" }, 401);

    const body = await req.json().catch(() => null);

    if (body?.action === "remap") {
      const result = await remap(device);
      await inBackground(syncAttendanceSheet(device.company_id as string | null));
      return json({ ok: true, ...result });
    }

    const punches: Punch[] = Array.isArray(body?.punches) ? body.punches : [];
    if (punches.length === 0) return json({ error: "No punches provided" }, 400);
    if (punches.length > 5000) return json({ error: "Too many punches in one request (max 5000)" }, 400);


    await admin.from("attendance_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);
    const result = await ingest(device, punches, typeof body?.source === "string" ? body.source : "device");
    await inBackground(syncAttendanceSheet(device.company_id as string | null));
    return json({ ok: true, ...result });
  } catch (e) {
    console.error("zkteco-attendance error", e);
    return json({ error: String(e) }, 500);
  }
});
