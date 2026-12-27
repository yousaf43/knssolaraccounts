import type { InvoiceItem, PurchaseOrder } from "@/data/mockData";

// Confirmed is the existing persisted approval status; Received retains its stock.
export const purchaseIsApproved = (status: PurchaseOrder["status"]) =>
  status === "confirmed" || status === "received";

export function purchaseStockChange(previous: PurchaseOrder | null, items: InvoiceItem[], status: PurchaseOrder["status"]) {
  const old = new Map<string, number>();
  for (const item of previous?.items || []) {
    if (item.inventoryItemId) old.set(item.inventoryItemId,
      (old.get(item.inventoryItemId) || 0) + (item.purchaseStockQty ?? item.qty ?? 0));
  }
  const legacyPending = !!previous && previous.status === "pending" && status === "pending"
    && previous.items.some(i => i.inventoryItemId && (i.purchaseStockQty === undefined || i.purchaseStockQty > 0));
  const next = new Map<string, number>();
  const savedItems = items.map(item => {
    const contribution = item.inventoryItemId && purchaseIsApproved(status) ? item.qty || 0 : 0;
    if (item.inventoryItemId) next.set(item.inventoryItemId, (next.get(item.inventoryItemId) || 0) + contribution);
    return { ...item, purchaseStockQty: contribution };
  });
  // Old pending POs already added stock. Do not silently rewrite historical stock on a notes edit.
  if (legacyPending) {
    next.clear();
    old.forEach((qty, id) => next.set(id, qty));
    const remaining = new Map(old);
    for (const item of savedItems) {
      if (item.inventoryItemId) {
        item.purchaseStockQty = remaining.get(item.inventoryItemId) || 0;
        remaining.delete(item.inventoryItemId);
      }
    }
    // Removed legacy lines need their contribution reversed rather than lost.
    remaining.forEach((_qty, id) => next.delete(id));
  }
  const changes: InvoiceItem[] = [];
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const qty = (next.get(id) || 0) - (old.get(id) || 0);
    if (qty) changes.push({ inventoryItemId: id, qty, description: "", rate: 0, amount: 0 });
  }
  return { items: savedItems, changes };
}