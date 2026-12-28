import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download } from "lucide-react";
import type { Customer, Invoice, InventoryItem } from "@/data/mockData";
import { buildCustomerSalesDetail, type CustomerSalesDetailRow } from "@/lib/customerSalesDetail";
import { buildXlsx, type SheetRow } from "@/lib/quotationTools";
import { useSettings } from "@/contexts/SettingsContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export function CustomerSalesDetail({ invoices, customers, inventory, from, to }: {
  invoices: Invoice[]; customers: Customer[]; inventory: InventoryItem[]; from?: Date; to?: Date;
}) {
  const { formatCurrency, formatDate, settings } = useSettings();
  const [customer, setCustomer] = useState("");
  const [product, setProduct] = useState("");
  const [filters, setFilters] = useState({ customer: "", product: "" });
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const rows = useMemo(() => buildCustomerSalesDetail(invoices, customers, inventory, { ...filters, from, to }), [invoices, customers, inventory, filters, from, to]);
  const money = (n: number) => formatCurrency(Math.round(n));
  const profitText = (n: number | null) => n === null ? "Cost missing" : money(n);
  const amount = rows.reduce((sum, r) => sum + r.amount, 0);
  const profit = rows.some(r => r.profit === null) ? null : rows.reduce((sum, r) => sum + (r.profit || 0), 0);
  const qty = rows.reduce((sum, r) => sum + r.qty, 0);
  const exportExcel = async () => {
    try {
      const sheet: SheetRow[] = [
        { cells: [settings.companyName || "K&S Solar Energy"], bold: true },
        { cells: ["Customer Wise Sales Detail"], bold: true },
        { cells: ["Period", from ? formatDate(from) : "All dates", to ? formatDate(to) : ""] },
        { cells: ["Customer filter", filters.customer, "Item / Brand filter", filters.product] },
        { cells: ["Cost: current Main Inventory. Profit excludes sales tax and operating expenses." ] },
        { cells: ["Invoice #", "Customer", "Document #", "Date", "Item Name", "Qty", "Cost Price", "Rate excl. Tax", "Amount incl. Tax", "Profit / Loss"], bold: true },
      ];
      rows.forEach(r => {
        r.lines.forEach(p => sheet.push({ cells: [r.number, r.customer, r.documentNumber, formatDate(r.date), p.name, p.qty, p.costPrice, p.rate, p.total, p.profit === null ? "Cost missing" : p.profit] }));
        sheet.push({ cells: [r.number, "Invoice Total", null, null, null, r.qty, null, null, r.amount, r.profit === null ? "Cost missing" : r.profit], bold: true });
      });
      sheet.push({ cells: ["Grand Total", null, null, null, null, qty, null, null, amount, profit === null ? "Cost missing" : profit], bold: true });
      const blob = await buildXlsx(sheet, [16, 40, 18, 16, 55, 12, 18, 18, 20, 20], "Customer Sales");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "Customer-Wise-Sales-Detail.xlsx";
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { toast.error("Could not export customer sales detail"); }
  };
  const toggle = (id: string) => setClosed(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const headings = ["Sr #", "Item Name", "Qty", "Cost Price", "Rate", "Amount", "Profit / Loss"];
  const lineTable = (r: CustomerSalesDetailRow) => <table className="w-full min-w-[800px] text-sm">
    <thead className="bg-muted/70"><tr>{headings.map((h, i) => <th key={h} className={`px-4 py-3 font-semibold ${i < 2 ? "text-left" : "text-right"}`}>{h}</th>)}</tr></thead>
    <tbody>{r.lines.map((p, i) => <tr key={i} className="border-b">
      <td className="px-4 py-3">{i + 1}</td><td className="px-4 py-3">{p.name}</td><td className="px-4 py-3 text-right tabular-nums">{p.qty}</td>
      <td className="px-4 py-3 text-right whitespace-nowrap">{p.costPrice === null ? "Missing" : money(p.costPrice)}</td><td className="px-4 py-3 text-right whitespace-nowrap">{money(p.rate)}</td><td className="px-4 py-3 text-right whitespace-nowrap">{money(p.total)}</td>
      <td className={`px-4 py-3 text-right whitespace-nowrap font-medium ${p.profit === null || p.profit < 0 ? "text-destructive" : "text-primary"}`}>{profitText(p.profit)}</td>
    </tr>)}</tbody><tfoot className="bg-accent/50 font-bold"><tr><td colSpan={2} className="px-4 py-3">Invoice Total</td><td className="px-4 py-3 text-right">{r.qty}</td><td colSpan={2}></td><td className="px-4 py-3 text-right whitespace-nowrap">{money(r.amount)}</td><td className={`px-4 py-3 text-right whitespace-nowrap ${r.profit === null || r.profit < 0 ? "text-destructive" : "text-primary"}`}>{profitText(r.profit)}</td></tr></tfoot>
  </table>;
  return <section className="space-y-5 rounded-lg border bg-card p-4 sm:p-6">
    <h2 className="text-xl font-bold">Customer Wise Sales Detail</h2>
    <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setFilters({ customer, product }); }}>
      <label className="flex-1 min-w-52 space-y-1 text-sm">Customer<Input aria-label="Customer sales search" placeholder="Customer, CNIC, phone or document" value={customer} onChange={e => setCustomer(e.target.value)} /></label>
      <label className="flex-1 min-w-44 space-y-1 text-sm">Item / Brand<Input aria-label="Item / Brand" placeholder="Item name, brand, model or SKU" value={product} onChange={e => setProduct(e.target.value)} /></label>
      <Button type="submit">Search</Button><Button type="button" variant="outline" onClick={() => { setCustomer(""); setProduct(""); setFilters({ customer: "", product: "" }); }}>Reset</Button>
    </form>
    <p className="text-xs text-muted-foreground">Cost Price uses current Main Inventory cost, not historical purchase cost. Rate and Profit / Loss exclude sales tax; Amount includes tax and saved discounts. Operating expenses are not included. Item filters total only matching items.</p>
    <div className="flex flex-wrap justify-between gap-3 text-sm"><span><strong>{rows.length}</strong> invoices · <strong>{qty}</strong> qty</span><div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setClosed(new Set())}>Expand all</Button><Button size="sm" variant="ghost" onClick={() => setClosed(new Set(rows.map(r => r.id)))}>Collapse all</Button><Button size="sm" variant="outline" disabled={!rows.length} onClick={exportExcel}><Download className="mr-2 h-4 w-4" />Excel</Button></div></div>
    {rows.map(r => <article key={r.id} className="overflow-hidden rounded-lg border">
      <button type="button" aria-label={`Invoice ${r.number} details`} aria-expanded={!closed.has(r.id)} aria-controls={`customer-sale-${r.id}`} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 bg-primary/10 px-4 py-3 text-left text-sm" onClick={() => toggle(r.id)}>
        <span className="flex items-center gap-2 font-bold text-primary">{closed.has(r.id) ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}{r.number}</span><strong className="flex-1 min-w-44">{r.customer}</strong><span>Doc #: {r.documentNumber || "—"}</span><span>Date: {formatDate(r.date)}</span><strong>{r.lines.length} Items | {r.qty} Qty</strong>
      </button>
      <div id={`customer-sale-${r.id}`} hidden={closed.has(r.id)} className="overflow-x-auto">{lineTable(r)}</div>
    </article>)}
    {!rows.length && <p className="py-12 text-center text-muted-foreground">No sales found.</p>}
    <div className="flex flex-wrap justify-between gap-4 rounded-lg bg-muted px-4 py-3 font-bold"><span>Grand Total</span><span>{qty} Qty</span><span>{money(amount)}</span><span className={profit === null || profit < 0 ? "text-destructive" : "text-primary"}>{profitText(profit)}</span></div>
    {/* Complete export table is deliberately independent of accordion state. */}
    <div className="hidden" aria-hidden="true"><table id="report-print-table"><caption>Cost: current Main Inventory; profit excludes sales tax and operating expenses. Customer: {filters.customer || "All"}; Item / Brand: {filters.product || "All"}.</caption>
      <thead><tr>{["Invoice #", "Customer", "Document #", "Date", "Item Name", "Qty", "Cost Price", "Rate excl. Tax", "Amount incl. Tax", "Profit / Loss"].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r => <SalesExportRows key={r.id} row={r} money={money} date={formatDate} />)}</tbody><tfoot><tr><td colSpan={5}>Grand Total</td><td>{qty}</td><td colSpan={2}></td><td>{money(amount)}</td><td>{profitText(profit)}</td></tr></tfoot>
    </table></div>
  </section>;
}

function SalesExportRows({ row: r, money, date }: { row: CustomerSalesDetailRow; money: (n: number) => string; date: (d: string) => string }) {
  return <>{r.lines.map((p, i) => <tr key={i}><td>{r.number}</td><td>{r.customer}</td><td>{r.documentNumber}</td><td>{date(r.date)}</td><td>{p.name}</td><td>{p.qty}</td><td>{p.costPrice === null ? "Missing" : money(p.costPrice)}</td><td>{money(p.rate)}</td><td>{money(p.total)}</td><td>{p.profit === null ? "Cost missing" : money(p.profit)}</td></tr>)}<tr style={{ fontWeight: "bold", backgroundColor: "#f1f5f9" }}><td>{r.number}</td><td colSpan={4}>Invoice Total</td><td>{r.qty}</td><td colSpan={2}></td><td>{money(r.amount)}</td><td>{r.profit === null ? "Cost missing" : money(r.profit)}</td></tr></>;
}
