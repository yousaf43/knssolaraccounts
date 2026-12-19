import { describe, expect, it } from "vitest";
import type { Proposal } from "@/pages/Proposals";
import { copyProposal, nextProposalNumber, proposalTimeline, quotationPricing, scaleSchedule } from "@/lib/proposalOptions";

const source = {
  id: "original", proposalNo: "KS-20261029-01", date: "2026-10-29", status: "sent",
  customerName: "Customer", hideItemPrices: true, total: 180000,
  items: [{ brand: "JA", description: "Panel", qty: 3, unit: "Nos", unitPrice: 60000, amount: 180000 }],
  monthlyUnits: [120], battery: { brand: "Itel", units: 1 },
} as Proposal;

describe("proposal options", () => {
  it("duplicates all quotation details independently with a new number and no original ID", () => {
    const copy = copyProposal(source, "KS-20261031-02", "2026-10-31");
    expect(copy).not.toHaveProperty("id");
    expect(copy.proposalNo).toBe("KS-20261031-02");
    expect(copy.customerName).toBe("Customer");
    expect(copy.items).toEqual(source.items);
    expect(copy.hideItemPrices).toBe(true);
    expect(copy.status).toBe("draft");
    copy.items[0].qty = 9;
    expect(source.items[0].qty).toBe(3);
  });
  it("allocates a new number past existing suffixes even after deletions", () => {
    expect(nextProposalNumber(["KS-20261031-01", "KS-20261031-03", "KS-20261030-99"], "2026-10-31")).toBe("KS-20261031-04");
  });
  it("lump-sum pricing hides every item price and amount but preserves the total and quantities", () => {
    const result = quotationPricing(source);
    expect(result.items[0].unitPrice).toBeUndefined();
    expect(result.items[0].amount).toBeUndefined();
    expect(result.items[0].qty).toBe(3);
    expect(result.total).toBe(180000);
    expect(source.items[0].unitPrice).toBe(60000);
  });
  it("old and itemized proposals keep unit prices and line amounts", () => {
    const result = quotationPricing({ ...source, hideItemPrices: undefined });
    expect(result.items[0].unitPrice).toBe(60000);
    expect(result.items[0].amount).toBe(180000);
  });
  it("takes the discount off the items total and never below zero", () => {
    const result = quotationPricing({ ...source, discount: 30000, total: 150000 });
    expect(result.subtotal).toBe(180000);
    expect(result.discount).toBe(30000);
    expect(result.total).toBe(150000);
    expect(quotationPricing({ ...source, discount: 999999 }).total).toBe(0);
    expect(quotationPricing({ ...source, discount: -500 }).total).toBe(180000);
  });
  it("prints the chosen completion time and keeps the standard schedule when none is chosen", () => {
    expect(proposalTimeline({ timelineCount: 8, timelineUnit: "weeks" })?.label).toBe("8 weeks");
    expect(proposalTimeline({ timelineCount: 1, timelineUnit: "days" })?.label).toBe("1 day");
    expect(proposalTimeline({ timelineCount: 0 })).toBeNull();
    expect(proposalTimeline({})).toBeNull();
  });
  it("fits every schedule activity inside the chosen number of weeks", () => {
    const rows: [string, number, number][] = [["Contract", 0, 1], ["Grid", 6, 4], ["Handover", 10, 1]];
    for (const steps of [1, 3, 8, 24]) {
      for (const [, start, length] of scaleSchedule(rows, steps)) {
        expect(length).toBeGreaterThanOrEqual(1);
        expect(start + length).toBeLessThanOrEqual(steps);
      }
    }
    expect(scaleSchedule(rows, 8)[2]).toEqual(["Handover", 6, 2]);
  });
});
