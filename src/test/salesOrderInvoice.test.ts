import { describe, expect, it } from "vitest";
import { invoiceFromSalesOrder } from "@/lib/salesOrderInvoice";
import { expandStockQty } from "@/lib/stockLines";

const wire: any = { id: "w", name: "4MM 3 CORE WIRE", sku: "PRD-0115", qty: 208, productType: "stock", location: "main" };
const so: any = {
  id: "so1", number: "SO-010", customer: "MR ABBAS RAZA", date: "2026-12-16", deliveryDate: "2026-12-20",
  amount: 49000, status: "pending", tax: 0,
  items: [{ id: "l1", description: wire.name, qty: 175, rate: 280, amount: 49000, inventoryItemId: "w" }],
};

describe("sales order to invoice", () => {
  it("saves the converted invoice as approved so stock is deducted once only", () => {
    const inv = invoiceFromSalesOrder(so, "INV-900", "2026-12-17");
    expect(inv.status).toBe("approved");
    expect(inv.items).toEqual(so.items);
    const out = expandStockQty(inv.items, [wire]);
    expect(wire.qty - (out.get("w") || 0)).toBe(33);
  });

  it("keeps the order reference in the notes", () => {
    expect(invoiceFromSalesOrder(so, "INV-900", "2026-12-17").notes).toBe("Converted from SO-010");
    expect(invoiceFromSalesOrder({ ...so, notes: "Urgent" }, "INV-900", "2026-12-17").notes).toBe("From SO-010. Urgent");
  });
});
