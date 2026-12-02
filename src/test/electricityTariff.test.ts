import { describe, it, expect } from "vitest";
import { DEFAULT_TARIFF, computeSavings, detectCategory, industrialClass, monthlyBill, newestTariff } from "@/lib/electricityTariff";

const r = DEFAULT_TARIFF.rates;
const tax = (x: number) => x * (1 + r.gst / 100);

describe("electricity tariff", () => {
  it("detects flour mill as industrial, shop as commercial, tube-well as agricultural", () => {
    expect(detectCategory({ companyName: "Jamil Flour Mill" }).category).toBe("industrial");
    expect(detectCategory({ companyName: "Afridi Iron Store" }).category).toBe("commercial");
    expect(detectCategory({ address: "Chak 12 tube well" }).category).toBe("agricultural");
    expect(detectCategory({ customerName: "Ali Khan", systemKw: 10 }).category).toBe("domestic");
  });

  it("charges domestic 150 units telescopically (100 @ slab1 + 50 @ slab2)", () => {
    const energy = 100 * 22.44 + 50 * 28.91;
    const expected = tax(energy + 150 * r.fpa + energy * r.electricityDuty / 100);
    expect(monthlyBill(150, "domestic", r)).toBeCloseTo(expected, 2);
  });

  it("charges domestic 450 units all at the 401-500 slab rate plus its fixed charge", () => {
    const energy = 450 * 38.95;
    const expected = tax(energy + 400 + 450 * r.fpa + energy * r.electricityDuty / 100);
    expect(monthlyBill(450, "domestic", r)).toBeCloseTo(expected, 2);
  });

  it("commercial uses a flat rate per unit", () => {
    const energy = 1000 * r.commercial;
    expect(monthlyBill(1000, "commercial", r)).toBeCloseTo(tax(energy + 1000 * r.fpa + energy * r.electricityDuty / 100), 2);
  });

  it("net billing: day-time use saves the full tariff, the rest is exported at PKR 8.13", () => {
    const usage = Array(12).fill(500);
    const gen = Array(12).fill(600);
    const sv = computeSavings(usage, gen, "domestic", r, true, { daytimeShare: 0.35 });
    expect(sv.exportRate).toBe(8.13);
    expect(sv.selfUse[0]).toBeCloseTo(175, 6);
    expect(sv.exported[0]).toBeCloseTo(425, 6);
    expect(sv.imported[0]).toBeCloseTo(325, 6);
    const month = monthlyBill(500, "domestic", r) - monthlyBill(325, "domestic", r) + 425 * 8.13;
    expect(sv.yearSave).toBe(Math.round(month * 12));
  });

  it("without net billing surplus solar earns nothing", () => {
    const sv = computeSavings(Array(12).fill(500), Array(12).fill(600), "domestic", r, false, { daytimeShare: 0.35 });
    expect(sv.exportCredit.every((c) => c === 0)).toBe(true);
    expect(sv.yearSave).toBe(Math.round((monthlyBill(500, "domestic", r) - monthlyBill(325, "domestic", r)) * 12));
  });

  it("savings never exceed the bill plus export credit, even when the system is oversized", () => {
    const sv = computeSavings(Array(12).fill(64000), Array(12).fill(89000), "industrial", r, true, { systemKw: 700 });
    const before = sv.billBefore.reduce((a, b) => a + b, 0);
    const credit = sv.exportCredit.reduce((a, b) => a + b, 0);
    expect(sv.yearSave).toBeLessThan(before);
    expect(sv.yearSave).toBeLessThanOrEqual(Math.round(before - sv.billAfter.reduce((a, b) => a + b, 0) + credit));
  });

  it("industrial B-3: solar offsets off-peak units only, fixed MDI charges stay", () => {
    const sv = computeSavings([60000], [90000], "industrial", r, false, { sanctionedKw: 800, daytimeShare: 0.5 });
    expect(sv.industrialClass).toBe("B3");
    expect(sv.timeOfUse).toBe(true);
    expect(sv.fixedMonthly).toBe(1250 * 200);
    const perUnit = (23.67 + r.fpa + 23.67 * r.electricityDuty / 100) * (1 + r.gst / 100);
    expect(sv.billBefore[0] - sv.billAfter[0]).toBeCloseTo(30000 * perUnit, 2);
    expect(sv.billAfter[0]).toBeGreaterThan(1250 * 200 * (1 + r.gst / 100));
  });

  it("industrial class follows sanctioned load: ≤25 kW B-1, ≤500 kW B-2, above B-3", () => {
    expect(industrialClass(20)).toBe("B1");
    expect(industrialClass(300)).toBe("B2");
    expect(industrialClass(undefined, 700)).toBe("B3");
  });

  it("an older saved tariff is replaced by the newer built-in rates", () => {
    const old = { ...DEFAULT_TARIFF, effectiveDate: undefined, effectiveLabel: "01 Jan 2026", rates: { ...r, industrial: 30.765, exportRate: 10 } };
    expect(newestTariff(old).rates.exportRate).toBe(8.13);
    expect(newestTariff(old).rates.industrial).toBe(26.16);
  });
});
