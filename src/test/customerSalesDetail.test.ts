import { describe, it, expect } from "vitest";
import { buildCustomerSalesDetail } from "@/lib/customerSalesDetail";
import type { Invoice, InventoryItem } from "@/data/mockData";
const products = [
  ["I-TELL 6KW PRO HYBRID INVERTER", 123000, 121000, 1],
  ["I-TELL 5KW LITHIUM BATTERY", 210000, 207000, 2],
  ["I-TELL 4KW HYBRID PRO INVERTER", 98000, 94000, 1],
  ["I-TELL 3.2KW OFF-GRID INVERTER", 65000, 64000, 1],
];
const inventory = products.map(([name, costPrice], i) => ({ id: String(i), name, costPrice, location: "main" })) as InventoryItem[];
const invoice = { id: "a", number: "INV-791", documentNumber: "BK179", customer: "Mr. Abdul Rauf", date: "2026-12-20", status: "approved", amount: 693000, tax: 0,
  items: products.map(([description, , rate, qty], i) => ({ description, qty, rate, amount: Number(qty) * Number(rate), inventoryItemId: String(i) })) } as Invoice;
describe("customer-wise sales detail", () => {
  it("matches reference: 5 qty, 693000 sales and 13000 loss", () => {
    const [r] = buildCustomerSalesDetail([invoice], [], inventory);
    expect(r.qty).toBe(5); expect(r.amount).toBe(693000); expect(r.profit).toBe(-13000);
    expect(r.lines.map(p => p.profit)).toEqual([-2000, -6000, -4000, -1000]);
  });
  it("filters products without counting the whole mixed invoice", () => {
    const [r] = buildCustomerSalesDetail([invoice], [], inventory, { product: "battery" });
    expect(r.qty).toBe(2); expect(r.amount).toBe(414000); expect(r.profit).toBe(-6000);
  });
  it("excludes pending, duplicates and dates outside the range", () => {
    expect(buildCustomerSalesDetail([invoice, invoice, { ...invoice, id: "pending", status: "pending" }], [], inventory)).toHaveLength(1);
    expect(buildCustomerSalesDetail([invoice], [], inventory, { from: new Date(2026, 11, 21) })).toHaveLength(0);
    expect(buildCustomerSalesDetail([invoice], [], inventory, { to: new Date(2026, 11, 20) })).toHaveLength(1);
  });
  it("uses saved discount allocation and does not count tax as profit", () => {
    const [r] = buildCustomerSalesDetail([{ ...invoice, amount: (693000 - 13000) * 1.1, discount: 13000, tax: 10 }], [], inventory);
    expect(r.netSales).toBeCloseTo(680000); expect(r.profit).toBeCloseTo(-26000);
    expect(r.amount).toBeCloseTo(748000);
  });
  it("does not invent profits for missing cost or use a store cost", () => {
    const [r] = buildCustomerSalesDetail([invoice], [], inventory.map(p => p.id === "0" ? { ...p, location: "store" } : p));
    expect(r.lines[0].costPrice).toBeNull(); expect(r.profit).toBeNull();
  });
  it("resolves bundle component costs by ID and saved selling weights", () => {
    const bundle = { ...invoice, amount: 535000, items: [{ description: "System", qty: 1, rate: 535000, amount: 535000, adhocLines: [{ itemId: "0", qty: 1, rate: 121000 }, { itemId: "1", qty: 2, rate: 207000 }] }] };
    const [r] = buildCustomerSalesDetail([bundle], [], inventory);
    expect(r.lines).toHaveLength(2); expect(r.qty).toBe(3); expect(r.profit).toBe(-8000);
  });
});
