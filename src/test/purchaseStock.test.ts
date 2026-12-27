import { describe, expect, it } from "vitest";
import type { InvoiceItem, PurchaseOrder } from "@/data/mockData";
import { purchaseStockChange } from "@/lib/purchaseStock";
const item = (qty: number, purchaseStockQty?: number): InvoiceItem => ({ inventoryItemId: "wire", description: "Wire", qty, rate: 200, amount: qty * 200, purchaseStockQty });
const order = (status: PurchaseOrder["status"], items: InvoiceItem[]) => ({ status, items } as PurchaseOrder);
describe("PO stock approval", () => {
  it("does not add stock on pending save or pending edits", () => {
    const pending = purchaseStockChange(null, [item(175)], "pending");
    expect(pending.changes).toEqual([]);
    expect(pending.items[0].purchaseStockQty).toBe(0);
    expect(purchaseStockChange(order("pending", pending.items), [item(200)], "pending").changes).toEqual([]);
  });
  it("adds stock once on approval, including repeated product lines", () => {
    const approved = purchaseStockChange(order("pending", [item(175, 0)]), [item(100), item(75)], "confirmed");
    expect(approved.changes.map(i => i.qty)).toEqual([175]);
    expect(purchaseStockChange(order("confirmed", approved.items), approved.items, "confirmed").changes).toEqual([]);
    expect(purchaseStockChange(order("confirmed", approved.items), approved.items, "received").changes).toEqual([]);
  });
  it("applies only the difference on approved edits", () => {
    expect(purchaseStockChange(order("confirmed", [item(175, 175)]), [item(180)], "confirmed").changes[0].qty).toBe(5);
  });
  it("reverses the stock contribution on cancellation", () => {
    expect(purchaseStockChange(order("confirmed", [item(175, 175)]), [item(175)], "cancelled").changes[0].qty).toBe(-175);
  });
  it("does not add legacy stock a second time at approval", () => {
    expect(purchaseStockChange(order("pending", [item(175)]), [item(175)], "confirmed").changes).toEqual([]);
    const saved = purchaseStockChange(order("pending", [item(175)]), [item(175)], "pending");
    expect(saved.changes).toEqual([]);
    expect(purchaseStockChange(order("pending", saved.items), saved.items, "pending").changes).toEqual([]);
  });
});