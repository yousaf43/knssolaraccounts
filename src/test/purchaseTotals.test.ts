import { describe, expect, it } from "vitest";
import { DEFAULT_PURCHASE_TAX, purchaseTotals } from "@/lib/purchaseTotals";

const items = [48000, 45000, 45000, 88000, 64000].map(amount => ({ amount }));
describe("Purchase totals", () => {
  it("defaults new purchases to zero tax: screenshot items total Rs 290,000", () => {
    expect(DEFAULT_PURCHASE_TAX).toBe(0);
    expect(purchaseTotals(items, DEFAULT_PURCHASE_TAX)).toEqual({ subtotal: 290000, tax: 0, total: 290000 });
  });
  it("preserves an explicitly selected 10% tax with a separate breakdown", () => {
    expect(purchaseTotals(items, 10)).toEqual({ subtotal: 290000, tax: 29000, total: 319000 });
  });
});