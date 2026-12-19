import { describe, expect, it } from "vitest";
import { proposalHtml } from "@/lib/proposalPrint";

const base: any = {
  id: "1", proposalNo: "KS-1", date: "2026-12-18", validDays: 7, customerName: "Mubashar",
  companyName: "", address: "Sardar Pur", city: "", phone: "", cnic: "", systemType: "on-grid",
  systemKw: 299.72, panelQty: 508, panelWatt: 590, panelBrand: "ZNSHINE", panelWarranty: "30 years",
  inverterKw: 300, inverterBrand: "Huawei", inverterWarranty: "5 years", includeInverter: true,
  structureQty: 540, structureType: "P1", netBilling: true, earthing: true, disco: "FESCO",
  tariffCategory: "industrial", sanctionedKw: 320, battery: null,
  monthlyUnits: [1850, 2100, 2250, 1540, 4400, 4580, 6530, 6560, 5720, 2839, 3721, 2350],
  items: [{ brand: "Panels", description: "590W", qty: 508, unit: "Nos", unitPrice: 48031.496, amount: 24400000 }],
  total: 23900000, discount: 500000, paymentMethod: "Bank / Cash", delivery: "", terms: "", salesExec: "",
  signedName: "", signedTitle: "", signedPhone: "", signedEmail: "", status: "draft",
};
const html = (p: any) => proposalHtml(p, { name: "K&S", address: "", phone: "", email: "", logoUrl: "" }, (d) => String(d));

describe("proposal offer options in the PDF", () => {
  it("full self-use prints zero export and the 2.3 year payback on the discounted total", () => {
    const out = html({ ...base, fullSelfUse: true, omOptional: true });
    expect(out).toContain("PKR 872,945");
    expect(out).toContain("PKR 10,475,340");
    expect(out).toContain("2.3 years");
    expect(out).toContain("No export assumed");
    expect(out).toContain("Not applicable (100% self-use assumed)");
    expect(out).not.toContain("net billing export at PKR");
  });
  it("shows subtotal, discount and the total after discount", () => {
    const out = html(base);
    expect(out).toContain("PKR 24,400,000");
    expect(out).toContain("− PKR 500,000");
    expect(out).toContain("Total Investment after Discount</span><b>PKR 23,900,000");
    expect(html({ ...base, discount: 0, total: 24400000 })).not.toContain("Discount");
  });
  it("prints the chosen completion time on the schedule and timeline pages", () => {
    const out = html({ ...base, timelineCount: 8, timelineUnit: "weeks" });
    expect(out).toContain("<th>W8</th>");
    expect(out).not.toContain("<th>W9</th>");
    expect(out).toContain("≈ 8 weeks");
    expect(out).not.toContain("≈ 2–3 weeks");
    expect(html(base)).toContain("<th>W12</th>");
  });
  it("marks operations and maintenance optional and leaves its cost out of the model", () => {
    const out = html({ ...base, omOptional: true });
    expect(out).toContain("Operations and Maintenance (Optional)");
    expect(out).toContain("not included in the Total Investment");
    expect(out).not.toContain("O&amp;M 1% of cost per year");
    expect(html(base)).toContain("O&amp;M 1% of cost per year");
  });
});
