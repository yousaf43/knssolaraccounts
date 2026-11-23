import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { buildSheetSnapshot, SHEET_ID, type Row } from './model.ts';
import { writeSheetSnapshot } from './writer.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const requestSchema = z.object({ action: z.literal('sync') }).strict();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const authorization = req.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sign in before updating the sheet.' }, 401);
    const client = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_ANON_KEY') || '', { global: { headers: { Authorization: authorization } } });
    const { data: identity, error: authError } = await client.auth.getUser();
    if (authError || !identity.user) return json({ error: 'Sign in before updating the sheet.' }, 401);
    const input = requestSchema.safeParse(await req.json());
    if (!input.success) return json({ error: 'Invalid sync request.' }, 400);
    const [{ data: profile, error: profileError }, { data: role, error: roleError }, { data: access, error: accessError }] = await Promise.all([
      client.from('profiles').select('company_id').eq('user_id', identity.user.id).single(),
      client.from('user_roles').select('role').eq('user_id', identity.user.id).single(),
      client.from('user_menu_access').select('menus').eq('user_id', identity.user.id).maybeSingle(),
    ]);
    if (profileError || roleError || accessError || !profile?.company_id || !role) return json({ error: 'Your company or report access could not be verified.' }, 403);
    const allowed = role.role === 'admin' || (access ? access.menus.includes('/reports') : role.role === 'accountant');
    if (!allowed) return json({ error: 'You do not have access to Reports.' }, 403);
    const boundCompany = Deno.env.get('GOOGLE_SHEETS_COMPANY_ID');
    if (!boundCompany) return json({ error: 'Google Sheet sync is configured on the live Hostinger account only.' }, 409);
    if (profile.company_id !== boundCompany) return json({ error: 'This Google Sheet belongs to a different company.' }, 403);
    const gatewayKey = Deno.env.get('LOVABLE_API_KEY');
    const connectionKey = Deno.env.get('GOOGLE_SHEETS_API_KEY');
    if (!gatewayKey || !connectionKey) return json({ error: 'Google Sheets connection needs to be configured.' }, 503);
    async function gateway(path: string, method = 'GET', body?: unknown) {
      const response = await fetch(`https://connector-gateway.lovable.dev/google_sheets/v4/spreadsheets/${SHEET_ID}${path}`, {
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
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await client.from(table).select(columns).eq('company_id', profile.company_id).order('id').range(offset, offset + 999);
        if (error) throw new Error(`Could not read ${table}: ${error.message}`);
        rows.push(...(data || []));
        if (!data || data.length < 1000) return rows;
      }
    }
    const [invoices, receipts, inventory] = await Promise.all([
      readAll('invoices', 'id,number,customer,date,status,amount,payments,items'),
      readAll('receipts', 'id,invoice_number,customer,amount'),
      readAll('inventory', 'id,name,category,product_type,sale_price,bundle_items'),
    ]);
    const snapshot = buildSheetSnapshot(invoices, receipts, inventory);
    return json(await writeSheetSnapshot(snapshot, gateway));
  } catch (error) {
    const failure = error as { status?: number; message?: string; details?: string };
    return json({ error: failure.message || 'Could not update Google Sheet.', ...(failure.details ? { details: failure.details, status: failure.status } : {}) }, failure.status || 500);
  }
});