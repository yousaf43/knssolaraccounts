import type { InvoiceItem } from "@/data/mockData";

export const DEFAULT_PURCHASE_TAX = 0;

export function purchaseTotals(items: Pick<InvoiceItem, "amount">[], taxPercent: number) {
  const subtotal = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const tax = subtotal * (taxPercent / 100);
  return { subtotal, tax, total: subtotal + tax };
}