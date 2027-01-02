import type { InventoryItem, Invoice } from "@/data/mockData";
import { expandStockQty } from "@/lib/stockLines";
import { isStockTrackedItem } from "@/lib/oldBalance";

export type StockAuditEntry = {
  invoice: string; customer: string; product: string; code: string;
  before: number | null; deducted: number; remaining: number | null;
  status: "Deducted" | "Restored" | "Negative stock" | "Unlinked — verify stock/service";
};
export const deductedStatus = (status?: string) => status === "approved" || status === "paid";
export const invoiceStockQty = (invoice: Invoice | undefined, inventory: InventoryItem[]) =>
  invoice && deductedStatus(invoice.status) ? expandStockQty(invoice.items, inventory) : new Map<string, number>();

/** Uses the same expanded quantities as the stock writer, including bundle components. */
export function stockAuditEntries(invoice: Invoice, inventory: InventoryItem[], oldQty: Map<string, number>, newQty: Map<string, number>, checkLinks = true): StockAuditEntry[] {
  const entries: StockAuditEntry[] = [];
  for (const id of new Set([...oldQty.keys(), ...newQty.keys()])) {
    const item = inventory.find(i => i.id === id);
    const deducted = (newQty.get(id) || 0) - (oldQty.get(id) || 0);
    if (!item || !isStockTrackedItem(item) || !deducted) continue;
    const remaining = item.qty - deducted;
    entries.push({ invoice: invoice.number, customer: invoice.customer, product: item.name, code: item.sku,
      before: item.qty, deducted, remaining, status: remaining < 0 ? "Negative stock" : deducted > 0 ? "Deducted" : "Restored" });
  }
  if (checkLinks) {
    for (const line of invoice.items || []) {
      const item = inventory.find(i => i.id === line.inventoryItemId);
      const components = line.adhocLines?.length ? line.adhocLines : line.bundleItemPrices?.length ? line.bundleItemPrices : item?.bundleItems;
      if (components?.length) {
        for (const component of components) {
          if (!inventory.some(i => i.id === component.itemId)) entries.push({ invoice: invoice.number, customer: invoice.customer,
            product: `${line.description} / missing component ${component.itemId || "link"}`, code: "", before: null, deducted: 0, remaining: null, status: "Unlinked — verify stock/service" });
        }
      } else if (!item && line.qty) {
        entries.push({ invoice: invoice.number, customer: invoice.customer, product: line.description, code: "",
          before: null, deducted: 0, remaining: null, status: "Unlinked — verify stock/service" });
      }
    }
  }
  return entries;
}

export function parseStockAudit(details: string): StockAuditEntry | null {
  try {
    const entry = JSON.parse(details);
    return typeof entry.invoice === "string" && typeof entry.product === "string" && typeof entry.deducted === "number" ? entry : null;
  } catch { return null; }
}