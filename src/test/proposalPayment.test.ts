import { describe, expect, it } from "vitest";
import { proposalPaymentMethod } from "@/lib/proposalPayment";

describe("full advance proposal payment", () => {
  it("removes the old automatic 70/30 split", () => {
    expect(proposalPaymentMethod("70% advance payment and 30% after delivery.")).toBe("Bank / Cash");
  });
  it("preserves an actual payment method", () => {
    expect(proposalPaymentMethod("Bank transfer")).toBe("Bank transfer");
  });
});