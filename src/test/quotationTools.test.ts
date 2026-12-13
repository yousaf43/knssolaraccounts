import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { xlsxZip, quotationSheetRows, quotationTotals, quotationWhatsAppText, sampleFromQuotation, sampleSeed, whatsappLink, whatsappNumber } from "@/lib/quotationTools";

const doc = {
  number: "QTN-007", customer: "Ali Traders", date: "2026-12-12", dueDate: "2026-12-20", projectName: "5kW Hybrid",
  items: [
    { description: "Solar Panel 585W", qty: 10, rate: 20000, amount: 200000 },
    { description: "Inverter 6kW", qty: 1, rate: 150000, amount: 150000 },
  ],
  notes: "Delivery in 3 days", tax: 0, discount: 10000,
};
const f = { money: (n: number) => `Rs ${n}`, date: (d: string) => d.split("-").reverse().join("-") };

describe("quotation tools", () => {
  it("totals subtract the flat discount then add tax", () => {
    expect(quotationTotals(doc).total).toBe(340000);
    expect(quotationTotals({ ...doc, tax: 10 }).total).toBe(374000);
  });

  it("a sample keeps items and pricing but never the customer, number or dates", () => {
    const sample = sampleFromQuotation(" 5kW Hybrid ", doc, "s1");
    expect(sample).toEqual({ id: "s1", name: "5kW Hybrid", projectName: "5kW Hybrid", items: doc.items, notes: doc.notes, tax: 0, discount: 10000 });
    const seed = sampleSeed(sample);
    expect(Object.keys(seed).sort()).toEqual(["discount", "items", "notes", "projectName", "tax"]);
    seed.items[0].rate = 1;
    expect(sample.items[0].rate).toBe(20000);
  });

  it("turns Pakistani numbers into WhatsApp numbers", () => {
    expect(whatsappNumber("0300-1234567")).toBe("923001234567");
    expect(whatsappNumber("+92 300 1234567")).toBe("923001234567");
    expect(whatsappNumber("3001234567")).toBe("923001234567");
    expect(whatsappNumber("12345")).toBe("");
    expect(whatsappLink("", "hi there")).toBe("https://wa.me/?text=hi%20there");
    expect(whatsappLink("03001234567", "hi")).toBe("https://wa.me/923001234567?text=hi");
  });

  it("WhatsApp message lists every item and the total", () => {
    const text = quotationWhatsAppText(doc, { name: "K&S Solar", phone: "0453" }, f);
    expect(text).toContain("*Quotation QTN-007*");
    expect(text).toContain("1. Solar Panel 585W");
    expect(text).toContain("10 x Rs 20000 = Rs 200000");
    expect(text).toContain("Discount: -Rs 10000");
    expect(text).toContain("*Total: Rs 340000*");
    expect(text).toContain("Valid until: 20-12-2026");
  });

  it("Excel file is a real workbook with numeric amounts", async () => {
    const rows = quotationSheetRows(doc, { name: "K&S Solar" }, f);
    expect(rows.find((r) => r.cells[3] === "Total")?.cells[4]).toBe(340000);
    const bytes = await xlsxZip(rows, [14, 60, 10, 16, 18]).generateAsync({ type: "uint8array" });
    const zip = await JSZip.loadAsync(bytes);
    const sheetFile = zip.file("xl/worksheets/sheet1.xml");
    if (!sheetFile) throw new Error("Missing sheet");
    const sheet = await sheetFile.async("string");
    expect(sheet).toContain("<v>340000</v>");
    expect(sheet).toContain("Solar Panel 585W");
    expect(zip.file("xl/workbook.xml")).toBeTruthy();
  });
});
