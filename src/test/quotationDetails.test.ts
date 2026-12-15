import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { quotationFromDb, quotationToDb, quotationSampleFromDb, quotationSampleToDb } from "@/hooks/useAppData";

describe("saved quotation details", () => {
  it("round-trips capacity and executive contact through saved quotation fields", () => {
    const row = { id: "q1", system_capacity_kw: "10.5", sales_executive_phone: "03001234567" };
    const saved = quotationToDb(quotationFromDb(row), "u1");
    expect(saved.system_capacity_kw).toBe(10.5);
    expect(saved.sales_executive_phone).toBe("03001234567");
  });
  it("keeps old quotations editable when both fields are absent", () => {
    const saved = quotationToDb(quotationFromDb({ id: "q2" }), "u1");
    expect(saved.system_capacity_kw).toBeNull();
    expect(saved.sales_executive_phone).toBe("");
  });
  it("round-trips the sample capacity without the old executive phone", () => {
    const saved = quotationSampleToDb(quotationSampleFromDb({ id: "s1", system_capacity_kw: "700", sales_executive_phone: "03001234567" }), "u1");
    expect(saved.system_capacity_kw).toBe(700);
    expect(saved).not.toHaveProperty("sales_executive_phone");
  });
});
