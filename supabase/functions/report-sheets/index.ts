import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { buildSheetSnapshot, buildStockRows, SHEET_ID, type Row } from './model.ts';
import { writeSheetSnapshot } from './writer.ts';
import { drainSheetChanges, validSheetWebhook } from './automation.ts';
import { EXPENSE_SHEET_ID } from './expenses.ts';
import { writeExpenseSnapshot } from './expenseWriter.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sync') }).strict(),
  z.object({ action: z.literal('auto-sync'), lease: z.string().uuid() }).strict(),
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let release: (() => Promise<void>) | undefined;
  try {
    const input = requestSchema.safeParse(await req.json());
    if (!input.success) return json({ error: 'Invalid sync request.' }, 400);
    const boundCompany = Deno.env.get('GOOGLE_SHEETS_COMPANY_ID');
    let companyId: string;
    let client;
    const automatic = input.data.action === 'auto-sync';
    if (automatic) {
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      if (!await validSheetWebhook(req.headers.get('x-sheet-webhook'), serviceKey, Deno.env.get('GOOGLE_SHEETS_WEBHOOK_TOKEN'))) return json({ error: 'Invalid sheet webhook.' }, 401);
      if (!boundCompany) return json({ error: 'Automatic sync is not configured here.' }, 409);
      companyId = boundCompany;
      client = createClient(Deno.env.get('SUPABASE_URL') || '', serviceKey);
    } else {
    const authorization = req.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sign in before updating the sheet.' }, 401);
    client = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_ANON_KEY') || '', { global: { headers: { Authorization: authorization } } });
    const { data: identity, error: authError } = await client.auth.getUser();
    if (authError || !identity.user) return json({ error: 'Sign in before updating the sheet.' }, 401);
    const [{ data: profile, error: profileError }, { data: role, error: roleError }, { data: access, error: accessError }] = await Promise.all([
      client.from('profiles').select('company_id').eq('user_id', identity.user.id).single(),
      client.from('user_roles').select('role').eq('user_id', identity.user.id).single(),
      client.from('user_menu_access').select('menus').eq('user_id', identity.user.id).maybeSingle(),
    ]);
    if (profileError || roleError || accessError || !profile?.company_id || !role) return json({ error: 'Your company or report access could not be verified.' }, 403);
    const allowed = role.role === 'admin' || (access ? access.menus.includes('/reports') : role.role === 'accountant');
    if (!allowed) return json({ error: 'You do not have access to Reports.' }, 403);
    if (!boundCompany) return json({ error: 'Google Sheet sync is configured on the live Hostinger account only.' }, 409);
    if (profile.company_id !== boundCompany) return json({ error: 'This Google Sheet belongs to a different company.' }, 403);
    companyId = profile.company_id;
    }
    const gatewayKey = Deno.env.get('LOVABLE_API_KEY');
    const connectionKey = Deno.env.get('GOOGLE_SHEETS_API_KEY');
    if (!gatewayKey || !connectionKey) return json({ error: 'Google Sheets connection needs to be configured.' }, 503);
    async function gateway(path: string, method = 'GET', body?: unknown, spreadsheetId = SHEET_ID) {
      const response = await fetch(`https://connector-gateway.lovable.dev/google_sheets/v4/spreadsheets/${spreadsheetId}${path}`, {
        method, headers: { Authorization: `Bearer ${gatewayKey}`, 'X-Connection-Api-Key': connectionKey || '', 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        const details = await response.text();
        console.error(`Google Sheets failed [${response.status}]: ${details}`);
        throw Object.assign(new Error('Google Sheets refused the update'), { status: response.status, details });
      }
      return response.json();
    }
    async function readAll(table: string, columns: string): Promise<Row[]> {
      const rows: Row[] = [];
      for (let offset = 0; ;) {
        const { data, error } = await client.from(table).select(columns).eq('company_id', companyId).order('id').range(offset, offset + 999);
        if (error) throw new Error(`Could not read ${table}: ${error.message}`);
        rows.push(...(data || []));
        if (!data?.length) return rows;
        offset += data.length;
      }
    }
    const sync = async () => {
    const [invoices, receipts, inventory, expenses, ledger] = await Promise.all([
      readAll('invoices', 'id,number,customer,date,status,amount,payments,items'),
      readAll('receipts', 'id,invoice_number,customer,amount'),
      readAll('inventory', 'id,name,category,product_type,sale_price,bundle_items,qty,cost_price,sku,model,unique_code,location'),
      readAll('expenses', 'id,date,category,description,amount,payment_method,cash_given_to,nominal_account'),
      readAll('ledger_entries', 'id,date,bank,type,amount,description'),
    ]);
    const snapshot = buildSheetSnapshot(invoices, receipts, inventory);
    const reports = await writeSheetSnapshot(snapshot, buildStockRows(inventory), gateway);
    const expenseResult = await writeExpenseSnapshot(expenses, ledger, (path, method, body) => gateway(path, method, body, EXPENSE_SHEET_ID));
    return { ...reports, ...expenseResult };
    };
    if (input.data.action === 'auto-sync') {
      const lease = input.data.lease;
      release = async () => {
        const { error } = await client.from('report_sheet_sync_state').update({ lease_id: null, lease_until: null }).eq('company_id', companyId).eq('lease_id', lease);
        if (error) console.error('Could not release sheet lease:', error.message);
        const { error: wakeError } = await client.rpc('wake_report_sheet_sync', { p_company: companyId });
        if (wakeError) console.error('Could not continue sheet sync:', wakeError.message);
      };
      const result = await drainSheetChanges(async () => {
        const { data, error } = await client.rpc('report_sheet_revision', { p_company: companyId, p_lease: lease });
        if (error) throw error;
        return Number(data);
      }, sync, async revision => {
        const { data, error } = await client.rpc('finish_report_sheet_sync', { p_company: companyId, p_lease: lease, p_revision: revision });
        if (error) throw error;
        return data === true;
      }, () => new Promise(resolve => setTimeout(resolve, 5000)));
      await release();
      release = undefined;
      return json(result);
    }
    // Manual refresh joins the same queue, rather than racing the automatic writer.
    const admin = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '');
    const { data: state, error: stateError } = await admin.from('report_sheet_sync_state').select('company_id').eq('company_id', companyId).maybeSingle();
    if (stateError) throw stateError;
    if (state) {
      const { data: target, error } = await admin.rpc('request_report_sheet_sync', { p_company: companyId });
      if (error) throw error;
      for (let attempt = 0; attempt < 18; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 5000));
        const { data: progress, error: progressError } = await admin.from('report_sheet_sync_state').select('synced_revision,last_synced_at').eq('company_id', companyId).single();
        if (progressError) throw progressError;
        if (Number(progress.synced_revision) >= Number(target)) return json({ ok: true, syncedAt: progress.last_synced_at });
      }
      return json({ error: 'Google Sheet update is still pending. It will continue automatically.' }, 503);
    }
    return json(await sync());
  } catch (error) {
    const failure = error as { status?: number; message?: string; details?: string };
    // Retain unsynced revisions but do not hot-loop provider failures; the next
    // accounting change retries automatically once the failed lease expires.
    return json({ error: failure.message || 'Could not update Google Sheet.', ...(failure.details ? { details: failure.details, status: failure.status } : {}) }, failure.status || 500);
  }
});