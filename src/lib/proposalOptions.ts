import type { Proposal } from "@/pages/Proposals";

export function nextProposalNumber(numbers: string[], date: string): string {
  const prefix = `KS-${date.replace(/-/g, "")}-`;
  const highest = numbers.reduce((max, number) => {
    if (!number.startsWith(prefix)) return max;
    const suffix = number.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(2, "0")}`;
}

export function copyProposal(source: Proposal, proposalNo: string, date: string): Omit<Proposal, "id"> {
  const { id: _id, ...data } = structuredClone(source);
  return { ...data, proposalNo, date, status: "draft" };
}

/** Discount in PKR, never negative and never more than the items total. */
export function proposalDiscount(subtotal: number, discount: unknown): number {
  const d = Math.round(Number(discount) || 0);
  return Math.min(Math.max(0, d), Math.max(0, subtotal));
}

export function quotationPricing(p: Pick<Proposal, "items" | "total" | "hideItemPrices" | "discount">) {
  const itemsSum = p.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const subtotal = itemsSum > 0 ? itemsSum : (Number(p.total) || 0) + Math.max(0, Number(p.discount) || 0);
  const discount = proposalDiscount(subtotal, p.discount);
  return {
    subtotal,
    discount,
    /** Net investment the customer pays; savings and payback use this figure. */
    total: discount > 0 ? subtotal - discount : p.total,
    items: p.items.map((item) => ({
      ...item,
      unitPrice: p.hideItemPrices ? undefined : item.unitPrice,
      amount: p.hideItemPrices ? undefined : item.amount,
    })),
  };
}

export type ProposalTimeline = { count: number; unit: "days" | "weeks"; label: string };

/** Completion time chosen for the proposal; null keeps the standard indicative schedule. */
export function proposalTimeline(p: Pick<Proposal, "timelineCount" | "timelineUnit">): ProposalTimeline | null {
  const unit = p.timelineUnit === "days" ? "days" : "weeks";
  const count = Math.min(unit === "days" ? 30 : 24, Math.round(Number(p.timelineCount) || 0));
  if (count < 1) return null;
  return { count, unit, label: `${count} ${count === 1 ? unit.slice(0, -1) : unit}` };
}

/** Fits schedule bars planned on a 12-step scale into the chosen number of steps. */
export function scaleSchedule<T extends [string, number, number, ...unknown[]]>(rows: T[], steps: number): T[] {
  return rows.map((row) => {
    const start = Math.min(steps - 1, Math.floor((row[1] * steps) / 12));
    const end = Math.min(steps, Math.max(start + 1, Math.ceil(((row[1] + row[2]) * steps) / 12)));
    return [row[0], start, end - start, ...row.slice(3)] as unknown as T;
  });
}
