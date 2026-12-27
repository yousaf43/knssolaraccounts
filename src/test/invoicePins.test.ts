import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Invoice } from "@/data/mockData";
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
import { isInvoicePinned, pinMetadata, pinnedInvoicesFirst, saveInvoicePin } from "@/lib/invoicePins";

const invoice = (id: string, pinned?: boolean) => ({ id, number: id, projectMeta: { pinned } } as Invoice);
describe("Invoice pins", () => {
  beforeEach(() => from.mockReset());
  it("excludes pins from the normal list without changing its order", () => {
    const invoices = [invoice("new"), invoice("old-pin", true), invoice("other"), invoice("second-pin", true)];
    expect(pinnedInvoicesFirst(invoices).map(i => i.id)).toEqual(["new", "other"]);
    expect(invoices[0].id).toBe("new");
  });
  it("shows only pinned invoices in the pinned view", () => {
    expect(pinnedInvoicesFirst([invoice("normal"), invoice("pin", true)], true).map(i => i.id)).toEqual(["pin"]);
  });
  it("unpin removes an invoice from the pinned view", () => {
    const unpinned = { ...invoice("pin", true), projectMeta: pinMetadata({ pinned: true }, false) };
    expect(isInvoicePinned(unpinned)).toBe(false);
    expect(pinnedInvoicesFirst([unpinned], true)).toEqual([]);
    expect(pinnedInvoicesFirst([unpinned]).map(i => i.id)).toEqual(["pin"]);
  });
  it("preserves unrelated metadata when saving and changes no financial fields", async () => {
    const read = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { project_meta: { siteRefId: "REF", civilWork: 900 } } }) };
    const write = { update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: "pin" } }) };
    from.mockReturnValueOnce(read).mockReturnValueOnce(write);
    expect(await saveInvoicePin("pin", true)).toEqual({ siteRefId: "REF", civilWork: 900, pinned: true });
    expect(write.update).toHaveBeenCalledWith({ project_meta: { siteRefId: "REF", civilWork: 900, pinned: true } });
    expect(write.eq).toHaveBeenCalledWith("id", "pin");
  });
  it("reports failed saves rather than pretending a pin persisted", async () => {
    const read = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ error: new Error("denied") }) };
    from.mockReturnValueOnce(read);
    await expect(saveInvoicePin("pin", true)).rejects.toThrow("denied");
    expect(from).toHaveBeenCalledTimes(1);
  });
});