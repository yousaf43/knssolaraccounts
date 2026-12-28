import type { Customer, Invoice, InventoryItem } from "@/data/mockData";
import { buildCNICSalesReport } from "@/lib/cnicSalesReport";
import { matchesQuery, normalize } from "@/lib/search";

/** Saved sales allocation includes discounts and reverses tax; only Main Inventory supplies costs. */
export function buildCustomerSalesDetail(invoices: Invoice[], customers: Customer[], inventory: InventoryItem[], options: {
  from?: Date; to?: Date; customer?: string; product?: string;
} = {}) {
  const main = inventory.filter(i => !i.location || i.location === "main");
  const byId = new Map(main.map(i => [i.id, i]));
  return buildCNICSalesReport(invoices, customers, main, { from: options.from, to: options.to, search: options.customer }).rows.map(row => {
    const lines = row.products.map(p => {
      const item = p.inventoryItemId ? byId.get(p.inventoryItemId) : undefined;
      const costPrice = item?.productType === "non-stock" ? 0 : item && Number(item.costPrice) > 0 ? Number(item.costPrice) : null;
      return { ...p, costPrice, rate: p.qty ? p.netSales / p.qty : 0,
        profit: costPrice === null ? null : p.netSales - costPrice * p.qty,
        model: item?.model || "", sku: item?.sku || "", category: item?.category || "" };
    }).filter(p => matchesQuery(options.product, p.name, p.model, p.sku, p.category));
    const qty = lines.reduce((s, p) => s + p.qty, 0);
    const amount = lines.reduce((s, p) => s + p.total, 0);
    const netSales = lines.reduce((s, p) => s + p.netSales, 0);
    const profit = lines.some(p => p.profit === null) ? null : lines.reduce((s, p) => s + (p.profit || 0), 0);
    return { ...row, lines, qty, amount, netSales, profit, customerKey: normalize(row.customer) };
  }).filter(row => row.lines.length > 0).sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));
}
export type CustomerSalesDetailRow = ReturnType<typeof buildCustomerSalesDetail>[number];
