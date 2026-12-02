import { describe, expect, it } from "vitest";
import { proposalHtml } from "@/lib/proposalPrint";

const base: any = {
  id: "1", proposalNo: "P-1", date: "2026-10-19", validDays: 3, customerName: "Test",
  companyName: "", address: "", city: "", phone: "", cnic: "", systemType: "on-grid",
  systemKw: 10, panelQty: 16, panelWatt: 625, panelBrand: "JA", panelWarranty: "30y",
  inverterKw: 10, inverterBrand: "Itel", inverterWarranty: "3y", includeInverter: true,
  structureQty: 8, structureType: "L2", netBilling: false, earthing: false, disco: "",
  tariffCategory: "auto", battery: null, monthlyUnits: new Array(12).fill(0),
  items: [], total: 0, paymentMethod: "", delivery: "", terms: "", salesExec: "",
  signedName: "", signedTitle: "", signedPhone: "", signedEmail: "", status: "draft",
};

function capture(p: any): string {
  return proposalHtml(p, { name: "K&S", address: "", phone: "", email: "", logoUrl: "" }, (d) => String(d));
}

describe("proposal inverter/battery step", () => {
  it("panels-only proposal hides the inverter from the printed PDF", () => {
    const html = capture({ ...base, includeInverter: false });
    expect(html).not.toContain("INVERTER CAPACITY");
    expect(html).not.toContain("Inverter</td>");
  });
  it("inverter+battery proposal shows both", () => {
    const html = capture({ ...base, battery: { type: "Lithium (LiFePO4)", brand: "Itel", model: "X", units: 2, kwhEach: 5.12, warranty: "5y" } });
    expect(html).toContain("Inverter");
    expect(html).toContain("Battery");
  });
});

import { inverterSummary, inverterTotalKw, legacyInverterFields, proposalInverters } from "@/lib/proposalInverters";

describe("multiple inverters in one system", () => {
  const four = [{ brand: "Huawei", model: "SUN2000", kw: 150, qty: 4, warranty: "5 years" }];
  it("totals quantity × size and describes each line", () => {
    expect(inverterTotalKw(four)).toBe(600);
    expect(inverterSummary(four)).toBe("4 × 150 kW Huawei SUN2000");
    const mixed = [{ brand: "Huawei", kw: 100, qty: 2, warranty: "" }, { brand: "Itel", kw: 50, qty: 1, warranty: "" }];
    expect(inverterTotalKw(mixed)).toBe(250);
    expect(inverterSummary(mixed)).toBe("2 × 100 kW Huawei + 50 kW Itel");
    expect(legacyInverterFields(mixed).inverterKw).toBe(250);
  });
  it("older proposals with one inverter still work", () => {
    expect(proposalInverters({ inverterKw: 10, inverterBrand: "Itel", inverterWarranty: "3y" })).toEqual([{ brand: "Itel", model: "", kw: 10, qty: 1, warranty: "3y" }]);
    expect(proposalInverters({ includeInverter: false, inverters: four })).toEqual([]);
  });
  it("the printed proposal lists every inverter", () => {
    const html = capture({ ...base, systemKw: 700, panelQty: 1120, inverters: four, inverterKw: 600 });
    expect(html).toContain("4 × 150 kW Huawei SUN2000");
    expect(html).toContain("600 kW");
  });
});
