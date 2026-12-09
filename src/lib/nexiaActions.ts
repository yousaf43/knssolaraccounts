import { supabase } from "@/integrations/supabase/client";
import { customerFromDb, supplierFromDb, expenseFromDb } from "@/hooks/useAppData";
import type { NexiaPlan } from "@/lib/nexiaActionGate";

/** Nexia's write actions. Each one is planned (validated and described) first and only runs through NexiaActionGate after the user confirms. */
export const NEXIA_WRITE_PROMPT = `
WRITE ACCESS IS ON: you can also make changes in the software with these tools: add_customer, update_customer, add_supplier, add_expense, add_washing_record, update_item_price, adjust_stock, delete_record.
RULES FOR CHANGES (never break these):
- Collect the needed details first; ask for anything missing. Never invent a name, amount, quantity or price.
- Calling a change tool does NOT save anything. It returns needs_confirmation. Read the details back to the user and ask for a clear yes. Only after the user's own yes call confirm_action.
- DELETE is sensitive: you must ask TWO separate times and get two separate yes answers; call confirm_action after each. If the user says no or is unsure, call cancel_action.
- Never say something was saved or deleted unless confirm_action returned status "done". If a tool returns an error, say it honestly.
- Invoices, receipts, sales orders, quotations, purchases and proposals cannot be created by you yet: open the page with open_page and guide the user.`;

const S = { type: "STRING" }, N = { type: "NUMBER" };
export const NEXIA_WRITE_DECLARATIONS = [
  { name: "add_customer", description: "Prepare a new customer. Needs confirmation.", parameters: { type: "OBJECT", properties: { name: S, phone: S, company: S, address: { ...S, description: "Address; CNIC may be included here" }, email: S }, required: ["name"] } },
  { name: "update_customer", description: "Prepare a change to an existing customer's phone, address, email or company (not the name). Needs confirmation.", parameters: { type: "OBJECT", properties: { name: { ...S, description: "Existing customer name" }, phone: S, address: S, email: S, company: S }, required: ["name"] } },
  { name: "add_supplier", description: "Prepare a new supplier. Needs confirmation.", parameters: { type: "OBJECT", properties: { name: S, phone: S, company: S, address: S, email: S }, required: ["name"] } },
  { name: "add_expense", description: "Prepare a new expense entry. Needs confirmation.", parameters: { type: "OBJECT", properties: { description: S, amount: { ...N, description: "PKR" }, category: { ...S, description: "e.g. Fuel, Salary, Rent, Office" }, payment_method: { ...S, description: "Cash, Bank or Petty Cash" }, date: { ...S, description: "YYYY-MM-DD, default today" } }, required: ["description", "amount", "category"] } },
  { name: "add_washing_record", description: "Prepare a solar washing service record. Needs confirmation.", parameters: { type: "OBJECT", properties: { customer: S, amount: { ...N, description: "PKR" }, panels: { ...N, description: "Number of panels washed" }, phone: S, address: S, notes: S, date: { ...S, description: "YYYY-MM-DD, default today" } }, required: ["customer", "amount", "panels"] } },
  { name: "update_item_price", description: "Prepare a new sale price and/or cost price for a Main Inventory item. Needs confirmation.", parameters: { type: "OBJECT", properties: { item: { ...S, description: "Item name, model or SKU" }, sale_price: N, cost_price: N }, required: ["item"] } },
  { name: "adjust_stock", description: "Prepare a manual stock increase or decrease for a Main Inventory item. Needs confirmation.", parameters: { type: "OBJECT", properties: { item: S, direction: { ...S, enum: ["increase", "decrease"] }, qty: N, reason: S }, required: ["item", "direction", "qty", "reason"] } },
  { name: "delete_record", description: "Prepare deleting a customer, supplier or expense (it moves to Trash). Needs TWO confirmations.", parameters: { type: "OBJECT", properties: { type: { ...S, enum: ["customer", "supplier", "expense"] }, name: { ...S, description: "Customer/supplier name, or expense description" }, amount: { ...N, description: "Expense amount, to pick the right expense" } }, required: ["type", "name"] } },
  { name: "confirm_action", description: "Run the waiting change. Call ONLY after the user themselves said yes to your question.", parameters: { type: "OBJECT", properties: {} } },
  { name: "cancel_action", description: "Drop the waiting change when the user says no.", parameters: { type: "OBJECT", properties: {} } },
];
export const NEXIA_WRITE_TOOLS = new Set(NEXIA_WRITE_DECLARATIONS.map((d) => d.name));

type Row = Record<string, any>;
export type WriteContext = { userId: string; allowed: (path: string) => boolean };
type Planned = NexiaPlan | { error: string; [key: string]: unknown };

const text = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => Number(v) || 0;
const rs = (v: number) => `Rs ${Math.round(v).toLocaleString("en-PK")}`;
const like = (q: string) => `%${q.replace(/[%_,()]/g, " ").trim()}%`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(text(v)) ? text(v) : today());
const table = (name: string) => supabase.from(name as never) as any;
const changed = (name: string) => window.dispatchEvent(new CustomEvent("cb-data-changed", { detail: name }));
const fail = (error: { message: string } | null) => (error ? { error: error.message } : null);

async function log(ctx: WriteContext, action: string, type: string, id: string, label: string, details: string) {
  await table("activity_logs").insert({ user_id: ctx.userId, action, item_type: type, item_id: id, item_label: label, details: `${details} (by Nexia AI)`.trim() });
}

/** Exactly one record, or an error the assistant can read back (not found / several matches). */
async function findOne(name: string, column: string, query: unknown, keep: (row: Row) => boolean = () => true): Promise<{ row: Row } | { error: string; [key: string]: unknown }> {
  const q = text(query);
  if (!q) return { error: "missing_name" };
  let request = table(name).select("*").limit(50);
  for (const word of q.split(/\s+/).slice(0, 5)) request = request.ilike(column, like(word));
  const { data, error } = await request;
  if (error) return { error: error.message };
  const rows = ((data || []) as Row[]).filter(keep);
  const exact = rows.filter((r) => text(r[column]).toLowerCase() === q.toLowerCase());
  const pick = exact.length === 1 ? exact : rows;
  if (!pick.length) return { error: "not_found", searched_for: q };
  if (pick.length > 1) return { error: "multiple_matches", instruction: "Ask the user which one they mean, then try again with the full name.", matches: pick.slice(0, 8).map((r) => ({ name: r[column], amount: r.amount, date: r.date })) };
  return { row: pick[0] };
}

async function addParty(kind: "customer" | "supplier", args: Row, ctx: WriteContext): Promise<Planned> {
  const name = text(args.name);
  if (!name) return { error: "missing_name" };
  const tbl = `${kind}s`;
  const { data } = await table(tbl).select("id").ilike("name", name.replace(/[%_]/g, " ")).limit(1);
  if (data?.length) return { error: "already_exists", instruction: `A ${kind} with this exact name already exists.` };
  const row = { id: crypto.randomUUID(), user_id: ctx.userId, name, phone: text(args.phone), company: text(args.company), address: text(args.address), email: text(args.email), outstanding: 0, ...(kind === "customer" ? { total_billed: 0 } : { total_paid: 0 }) };
  return {
    summary: `Add ${kind}: ${name}${row.phone ? `, phone ${row.phone}` : ""}${row.company ? `, company ${row.company}` : ""}${row.address ? `, address ${row.address}` : ""}`,
    destructive: false,
    run: async () => {
      const bad = fail((await table(tbl).insert(row)).error); if (bad) return bad;
      await log(ctx, "create", kind, row.id, name, `Company: ${row.company}`); changed(tbl);
      return { added: name };
    },
  };
}

export async function planNexiaAction(name: string, args: Row, ctx: WriteContext): Promise<Planned> {
  const denied = { error: "access_not_allowed" };
  switch (name) {
    case "add_customer": return ctx.allowed("/customers") ? addParty("customer", args, ctx) : denied;
    case "add_supplier": return ctx.allowed("/purchases") ? addParty("supplier", args, ctx) : denied;
    case "update_customer": {
      if (!ctx.allowed("/customers")) return denied;
      const found = await findOne("customers", "name", args.name);
      if ("error" in found) return found;
      const patch: Row = {};
      for (const key of ["phone", "address", "email", "company"]) if (text(args[key])) patch[key] = text(args[key]);
      if (!Object.keys(patch).length) return { error: "nothing_to_change" };
      return {
        summary: `Update customer ${found.row.name}: ${Object.entries(patch).map(([k, v]) => `${k} → ${v}`).join(", ")}`,
        destructive: false,
        run: async () => {
          const bad = fail((await table("customers").update(patch).eq("id", found.row.id)).error); if (bad) return bad;
          await log(ctx, "edit", "customer", found.row.id, found.row.name, Object.keys(patch).join(", ")); changed("customers");
          return { updated: found.row.name };
        },
      };
    }
    case "add_expense": {
      if (!ctx.allowed("/expenses")) return denied;
      const description = text(args.description), amount = num(args.amount);
      if (!description || amount <= 0) return { error: "missing_description_or_amount" };
      const row = { id: crypto.randomUUID(), user_id: ctx.userId, date: day(args.date), category: text(args.category) || "Other", description, amount, payment_method: text(args.payment_method) || "Cash" };
      return {
        summary: `Add expense: ${description}, ${rs(amount)}, category ${row.category}, paid by ${row.payment_method}, date ${row.date}`,
        destructive: false,
        run: async () => {
          const bad = fail((await table("expenses").insert(row)).error); if (bad) return bad;
          await log(ctx, "create", "expense", row.id, description, `Amount: ${amount}`); changed("expenses");
          return { added: description, amount_pkr: amount };
        },
      };
    }
    case "add_washing_record": {
      if (!ctx.allowed("/solar-washing")) return denied;
      const customer = text(args.customer), amount = num(args.amount), panels = num(args.panels);
      if (!customer || amount <= 0 || panels <= 0) return { error: "customer_amount_and_panels_required" };
      const row = { id: crypto.randomUUID(), user_id: ctx.userId, date: day(args.date), customer, amount, panels, type: "washing", notes: text(args.notes), phone: text(args.phone) || null, address: text(args.address) || null };
      return {
        summary: `Add solar washing: ${customer}, ${panels} panels, ${rs(amount)}, date ${row.date}`,
        destructive: false,
        run: async () => {
          const bad = fail((await table("solar_washing").insert(row)).error); if (bad) return bad;
          await log(ctx, "created", "solar_washing", row.id, customer, `Amount: ${amount}`); changed("solar_washing");
          return { added: customer, amount_pkr: amount };
        },
      };
    }
    case "update_item_price":
    case "adjust_stock": {
      if (!ctx.allowed("/inventory")) return denied;
      const found = await findOne("inventory", "name", args.item, (r) => (r.location || "main") === "main");
      if ("error" in found) return found;
      const item = found.row;
      if (name === "update_item_price") {
        const sale = num(args.sale_price), cost = num(args.cost_price);
        if (sale <= 0 && cost <= 0) return { error: "no_price_given" };
        const parts = [cost > 0 && `Cost: ${num(item.cost_price)} → ${cost}`, sale > 0 && `Sale: ${num(item.sale_price)} → ${sale}`].filter(Boolean).join(" | ");
        return {
          summary: `Change price of ${item.name}: ${parts}`,
          destructive: false,
          run: async () => {
            const patch = { ...(cost > 0 ? { cost_price: cost } : {}), ...(sale > 0 ? { sale_price: sale, price: sale } : {}) };
            const bad = fail((await table("inventory").update(patch).eq("id", item.id)).error); if (bad) return bad;
            // Same price audit trail as a manual price update on the Inventory page.
            await table("stock_adjustments").insert({ id: crypto.randomUUID(), user_id: ctx.userId, item_id: item.id, item_name: item.name, type: "increase", qty: 0, reason: "Price Update", date: today(), note: `${parts} | by Nexia AI` });
            await log(ctx, "edit", "inventory", item.id, item.name, parts); changed("inventory"); changed("stock_adjustments");
            return { updated: item.name };
          },
        };
      }
      const qty = num(args.qty), direction = args.direction === "decrease" ? "decrease" : "increase", reason = text(args.reason);
      if (qty <= 0 || !reason) return { error: "qty_and_reason_required" };
      if (direction === "decrease" && qty > num(item.qty)) return { error: "not_enough_stock", in_stock: num(item.qty) };
      return {
        summary: `${direction === "increase" ? "Increase" : "Decrease"} stock of ${item.name} by ${qty} (now ${num(item.qty)}), reason: ${reason}`,
        destructive: false,
        run: async () => {
          const { data: fresh } = await table("inventory").select("qty").eq("id", item.id).single();
          const next = num(fresh?.qty) + (direction === "increase" ? qty : -qty);
          if (next < 0) return { error: "not_enough_stock", in_stock: num(fresh?.qty) };
          const adjustment = { id: crypto.randomUUID(), user_id: ctx.userId, item_id: item.id, item_name: item.name, type: direction, qty, reason, date: today(), note: "by Nexia AI" };
          const bad = fail((await table("stock_adjustments").insert(adjustment)).error); if (bad) return bad;
          const failed = fail((await table("inventory").update({ qty: next }).eq("id", item.id)).error);
          if (failed) { await table("stock_adjustments").delete().eq("id", adjustment.id); return failed; }
          await log(ctx, "create", "stock_adjustment", adjustment.id, `${item.name} (${direction} ${qty})`, reason); changed("inventory"); changed("stock_adjustments");
          return { item: item.name, new_qty: next };
        },
      };
    }
    case "delete_record": {
      const kinds = {
        customer: { path: "/customers", tbl: "customers", column: "name", model: customerFromDb },
        supplier: { path: "/purchases", tbl: "suppliers", column: "name", model: supplierFromDb },
        expense: { path: "/expenses", tbl: "expenses", column: "description", model: expenseFromDb },
      } as const;
      const kind = kinds[args.type as keyof typeof kinds];
      if (!kind) return { error: "cannot_delete_this_type", instruction: "Only customers, suppliers and expenses can be deleted by Nexia." };
      if (!ctx.allowed(kind.path)) return denied;
      const amount = num(args.amount);
      const found = await findOne(kind.tbl, kind.column, args.name, (r) => !amount || num(r.amount) === amount);
      if ("error" in found) return found;
      const row = found.row, label = text(row[kind.column]);
      return {
        summary: `DELETE ${args.type}: ${label}${row.amount ? `, ${rs(num(row.amount))}, ${row.date}` : ""}${row.phone ? `, phone ${row.phone}` : ""} (moves to Trash)`,
        destructive: true,
        run: async () => {
          // Trash first, so a failed delete can never lose the record.
          const bad = fail((await table("trash").insert({ user_id: ctx.userId, item_type: args.type, item_id: row.id, item_data: kind.model(row) })).error); if (bad) return bad;
          const failed = fail((await table(kind.tbl).delete().eq("id", row.id)).error);
          if (failed) { await table("trash").delete().eq("item_id", row.id).eq("item_type", args.type); return failed; }
          await log(ctx, "delete", String(args.type), row.id, label, "Moved to Trash"); changed(kind.tbl);
          return { deleted: label, note: "It can be restored from Trash." };
        },
      };
    }
    default:
      return { error: "unknown_tool" };
  }
}
