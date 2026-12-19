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
describe("100% solar self-use (zero export)", () => {
  const units = [1850, 2100, 2250, 1540, 4400, 4580, 6530, 6560, 5720, 2839, 3721, 2350];
  const input = { systemKw: 299.72, monthlyUnits: units, netBilling: true, tariffCategory: "industrial" as const, sanctionedKw: 320 };

  it("values every solar unit at the off-peak rate and exports nothing", () => {
    const result = proposalSavings({ ...input, fullSelfUse: true }, DEFAULT_TARIFF);
    expect(Math.round(result.annualGen)).toBe(458841);
    expect(result.yearExport).toBe(0);
    expect(Math.round(result.yearSelf)).toBe(458841);
    expect(result.sv.avgRate).toBe(22.83);
    expect(result.sv.yearSave).toBe(10475340);
    expect(result.sv.monthSave).toBe(872945);
    expect((23900000 / result.sv.yearSave).toFixed(1)).toBe("2.3");
  });

  it("uses the rate typed by the user instead of the off-peak rate", () => {
    const result = proposalSavings({ ...input, fullSelfUse: true, selfUseRate: 30 }, DEFAULT_TARIFF);
    expect(result.sv.yearSave).toBe(458841 * 30);
  });

  it("leaves the normal net billing estimate unchanged when the option is off", () => {
    const result = proposalSavings(input, DEFAULT_TARIFF);
    expect(result.yearExport).toBeGreaterThan(400000);
    expect(result.sv.yearSave).toBeLessThan(5000000);
  });
});
