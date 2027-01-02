import { describe, expect, it } from "vitest";
import { stockAuditEntries, invoiceStockQty } from "@/lib/stockAudit";
import { canAccessMenu } from "@/lib/menuAccess";

const wire: any = { id: "wire", name: "4MM WIRE", sku: "PRD-0115", qty: 208, productType: "stock" };
const line: any = { description: wire.name, inventoryItemId: wire.id, qty: 175 };
const invoice: any = { number: "INV-785", customer: "MR ABBAS RAZA", items: [line], status: "approved" };
describe("Stock Deduct Log", () => {
  it("records 208 before, 175 deducted and 33 remaining", () => {
    expect(stockAuditEntries(invoice, [wire], new Map(), invoiceStockQty(invoice, [wire]))[0]).toMatchObject({ before: 208, deducted: 175, remaining: 33, invoice: "INV-785" });
  });
  it("pending invoices do not deduct and unchanged approvals do not repeat a movement", () => {
    expect(invoiceStockQty({ ...invoice, status: "pending" }, [wire]).size).toBe(0);
    const qty = invoiceStockQty(invoice, [wire]);
    expect(stockAuditEntries(invoice, [wire], qty, qty, false)).toEqual([]);
  });
  it("logs only the edit difference, and returns restore stock", () => {
    expect(stockAuditEntries(invoice, [wire], new Map([[wire.id, 170]]), new Map([[wire.id, 175]]))[0]).toMatchObject({ deducted: 5, remaining: 203 });
    expect(stockAuditEntries(invoice, [{ ...wire, qty: 33 }], new Map([[wire.id, 175]]), new Map())[0]).toMatchObject({ deducted: -175, remaining: 208, status: "Restored" });
  });
  it("flags unlinked manual lines without guessing their stock or calling a service a missing deduction", () => {
    const manual = { ...invoice, items: [{ description: "COPPER STRIP", qty: 1 }] };
    expect(stockAuditEntries(manual, [], new Map(), new Map())[0]).toMatchObject({ before: null, remaining: null, deducted: 0, status: "Unlinked — verify stock/service" });
    const service: any = { id: "service", productType: "non-stock" };
    expect(stockAuditEntries({ ...manual, items: [{ ...manual.items[0], inventoryItemId: service.id }] }, [service], new Map(), new Map())).toEqual([]);
  });
  it("logs bundle components and alerts for negative remaining quantities", () => {
    const bundle: any = { id: "bundle", productType: "bundle", bundleItems: [{ itemId: "wire", qty: 2 }] };
    const bundled = { ...invoice, items: [{ inventoryItemId: bundle.id, description: "Bundle", qty: 3 }] };
    const stock = [{ ...wire, qty: 5 }, bundle];
    expect(stockAuditEntries(bundled, stock, new Map(), invoiceStockQty(bundled, stock))[0]).toMatchObject({ deducted: 6, remaining: -1, status: "Negative stock" });
  });
  it("respects member-specific menu lists", () => {
    expect(canAccessMenu("/stock-deduct-log", "accountant", null)).toBe(true);
    expect(canAccessMenu("/stock-deduct-log", "sales", null)).toBe(false);
    expect(canAccessMenu("/stock-deduct-log", "accountant", ["/inventory"])).toBe(false);
  });
});