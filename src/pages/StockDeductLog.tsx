import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { supabase } from "@/integrations/supabase/client";
import { parseStockAudit } from "@/lib/stockAudit";
import { canAccessMenu } from "@/lib/menuAccess";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { History, RefreshCw } from "lucide-react";

const PAGE_SIZE = 25;
export default function StockDeductLog() {
  const { user, company, role, menuAccess } = useAuth();
  const { formatDate } = useSettings();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const search = params.get("search") || "", from = params.get("from") || "", to = params.get("to") || "";
  const alerts = params.get("alerts") === "true", page = Math.max(1, Number(params.get("page")) || 1);
  const update = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); value ? next.set(key, value) : next.delete(key); if (key !== "page") next.delete("page"); return next; });
  const logs = useQuery({
    queryKey: ["stock-deduct-log", user?.id, company?.id, search, from, to, alerts, page], enabled: !!user && !!company,
    queryFn: async () => {
      let query = supabase.from("activity_logs").select("id,item_label,item_id,details,created_at", { count: "exact" }).eq("company_id", company!.id).eq("item_type", "stock_deduct");
      if (search.trim()) query = query.ilike("details", `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`);
      if (alerts) query = query.eq("action", "stock_alert");
      if (from) query = query.gte("created_at", `${from}T00:00:00+05:00`);
      if (to) query = query.lte("created_at", `${to}T23:59:59.999+05:00`);
      query = query.order("created_at", { ascending: false }).order("id", { ascending: false });
      const rows: { id: string; item_label: string; item_id: string; details: string; created_at: string }[] = [];
      let offset = (page - 1) * PAGE_SIZE, count = 0;
      while (rows.length < PAGE_SIZE) {
        const result = await query.range(offset, offset + PAGE_SIZE - rows.length - 1);
        if (result.error) throw result.error;
        count = result.count || 0;
        if (!result.data.length) break;
        rows.push(...result.data); offset += result.data.length;
      }
      return { rows, count };
    },
  });
  useEffect(() => {
    const refresh = (event: Event) => { if ((event as CustomEvent).detail === "stock_deduct") void queryClient.invalidateQueries({ queryKey: ["stock-deduct-log"] }); };
    window.addEventListener("cb-data-changed", refresh);
    return () => window.removeEventListener("cb-data-changed", refresh);
  }, [queryClient]);
  return <div className="space-y-5">
    <div className="flex flex-wrap justify-between gap-3"><div><h1 className="text-2xl font-bold flex items-center gap-2"><History className="h-6 w-6 text-primary" />Stock Deduct Log</h1><p className="text-sm text-muted-foreground mt-1">Invoice stock movements, returns and items needing review.</p></div><Button variant="outline" onClick={() => void logs.refetch()}><RefreshCw className="w-4 h-4 mr-2" />Refresh</Button></div>
    <div className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">Exact before/remaining records start with the updated software. Older deductions are not reconstructed. Unlinked manual lines may be services: verify before adjusting stock. Concurrent edits by different users still require review.</div>
    <div className="flex flex-wrap gap-3 items-end">
      <div className="min-w-60 flex-1"><label htmlFor="stock-log-search" className="text-sm">Invoice, customer or product</label><Input id="stock-log-search" placeholder="Search stock log..." value={search} onChange={event => update("search", event.target.value)} /></div>
      <div><label htmlFor="stock-log-from" className="text-sm">From</label><DateInput id="stock-log-from" value={from} onChange={value => update("from", value)} /></div>
      <div><label htmlFor="stock-log-to" className="text-sm">To</label><DateInput id="stock-log-to" value={to} onChange={value => update("to", value)} /></div>
      <Button variant={alerts ? "default" : "outline"} aria-pressed={alerts} onClick={() => update("alerts", alerts ? "" : "true")}>Only Alerts</Button>
    </div>
    {logs.isError ? <div role="alert" className="text-destructive">Stock log could not be loaded: {logs.error.message}</div> : <div className="rounded-lg border bg-card overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead className="bg-muted/50"><tr>{["Date & Time", "Invoice", "Customer", "Product / Code", "Stock Before", "Deducted Qty", "Remaining", "Status"].map(title => <th key={title} className="text-left p-3 whitespace-nowrap">{title}</th>)}</tr></thead><tbody>
      {logs.isPending && <tr><td colSpan={8} className="text-center p-8">Loading stock log...</td></tr>}
      {logs.data?.rows.map(row => { const entry = parseStockAudit(row.details); return <tr key={row.id} className="border-t"><td className="p-3 whitespace-nowrap">{formatDate(new Date(row.created_at))}<div className="text-xs text-muted-foreground">{new Date(row.created_at).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" })}</div></td><td className="p-3">{canAccessMenu("/invoices", role, menuAccess) ? <Link className="text-primary underline" to={`/invoices?tab=invoices&search=${encodeURIComponent(row.item_label)}`}>{row.item_label}</Link> : row.item_label}</td><td className="p-3">{entry?.customer || "—"}</td><td className="p-3">{entry?.product || "Unreadable log"}<div className="text-xs text-muted-foreground">{entry?.code}</div></td><td className="p-3 tabular-nums">{entry?.before ?? "—"}</td><td className="p-3 tabular-nums">{entry ? entry.deducted < 0 ? `Restored ${-entry.deducted}` : entry.deducted : "—"}</td><td className="p-3 font-semibold tabular-nums">{entry?.remaining ?? "—"}</td><td className="p-3"><Badge variant={!entry || entry.before === null || entry.status === "Negative stock" ? "destructive" : "secondary"}>{entry?.status || "Invalid record"}</Badge></td></tr>; })}
      {logs.data?.rows.length === 0 && <tr><td colSpan={8} className="text-center p-8 text-muted-foreground">No stock log entries found.</td></tr>}
    </tbody></table></div>}
    <div className="flex justify-between items-center gap-3 text-sm"><span>{logs.data?.count || 0} records · Page {page}</span><div className="flex gap-2"><Button variant="outline" disabled={page <= 1 || logs.isFetching} onClick={() => update("page", String(page - 1))}>Previous</Button><Button variant="outline" disabled={page * PAGE_SIZE >= (logs.data?.count || 0) || logs.isFetching} onClick={() => update("page", String(page + 1))}>Next</Button></div></div>
  </div>;
}