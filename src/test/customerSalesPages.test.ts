import { beforeEach, describe, expect, it, vi } from "vitest";
const request = vi.hoisted(() => ({ range: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ order: () => ({ range: request.range }) }) }) }) } }));
import { readSalesReportPages } from "@/hooks/useCustomerSalesDetailData";
describe("complete sales report reads", () => {
  beforeEach(() => request.range.mockReset());
  it("continues after a short capped response until an empty page", async () => {
    request.range.mockResolvedValueOnce({ data: [{ id: "a" }, { id: "b" }] }).mockResolvedValueOnce({ data: [{ id: "c" }] }).mockResolvedValueOnce({ data: [] });
    expect(await readSalesReportPages("invoices", "company")).toEqual([{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(request.range.mock.calls).toEqual([[0, 499], [2, 501], [3, 502]]);
  });
  it("rejects incomplete data instead of presenting partial totals", async () => {
    request.range.mockResolvedValueOnce({ data: [{ id: "a" }] }).mockResolvedValueOnce({ error: new Error("read failed") });
    await expect(readSalesReportPages("invoices", "company")).rejects.toThrow("read failed");
  });
});
