import { describe, expect, it } from "vitest";
import { DEFAULT_TARIFF } from "@/lib/electricityTariff";
import { proposalSavings } from "@/lib/proposalSavings";

describe("700 kW industrial net billing", () => {
  it("prices self-use and exports separately while keeping fixed demand charges", () => {
    const result = proposalSavings({
      systemKw: 700, monthlyUnits: Array(12).fill(770179 / 12), netBilling: true,
      tariffCategory: "industrial", daytimeShare: 50, sanctionedKw: 800, mdiKw: 300,
    }, DEFAULT_TARIFF);
    expect(result.annualGen).toBeCloseTo(1071630, 5);
    expect(result.sv.yearSave).toBe(17407503);
    expect(result.sv.fixedMonthly).toBe(375000);
    expect(58275000 / result.sv.yearSave).toBeCloseTo(3.347694, 5);
  });
});