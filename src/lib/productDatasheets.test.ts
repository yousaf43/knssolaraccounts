import { describe, expect, it } from "vitest";
import { planDatasheets } from "./productDatasheets";

const inv = [
  { id: "inv", name: "Growatt 10kW", category: "Inverter" },
  { id: "pan", name: "Longi 585W", category: "Solar Panels" },
  { id: "ja", name: "JA 605W", category: "Solar Panels" },
  { id: "bat", name: "Dyness 5kWh", category: "Battery" },
];
const f = (inventoryId: string) => ({ id: inventoryId, inventoryId, filePath: `c/${inventoryId}.pdf`, fileName: `${inventoryId}.pdf` });

describe("planDatasheets", () => {
  it("uses each product's own sheet once, panels before inverters before batteries", () => {
    const r = planDatasheets(
      [{ inventoryId: "bat", description: "" }, { inventoryId: "inv", description: "" }, { inventoryId: "pan", description: "" }, { inventoryId: "pan", description: "" }],
      inv, [f("pan"), f("ja"), f("inv"), f("bat")]);
    expect(r.products.map((p) => p.inventoryId)).toEqual(["pan", "inv", "bat"]);
    expect(r.products[0].files.map((x) => x.inventoryId)).toEqual(["pan"]);
  });
  it("lists products without a datasheet as missing", () => {
    const r = planDatasheets([{ inventoryId: "ja", description: "" }, { description: "Wiring" }], inv, [f("pan")]);
    expect(r.products).toEqual([]);
    expect(r.missing).toEqual(["JA 605W"]);
  });
});
