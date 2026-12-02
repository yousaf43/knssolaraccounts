/** One inverter line in a proposal system; a system may combine several lines (e.g. 4 × 150 kW or 2 × 100 kW + 1 × 50 kW). */
export type ProposalInverter = { brand: string; model?: string; kw: number; qty: number; warranty: string };

type InverterSource = {
  includeInverter?: boolean;
  inverters?: ProposalInverter[];
  inverterKw?: number;
  inverterBrand?: string;
  inverterWarranty?: string;
};

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Inverter lines for editing: saved list, or one line built from older single-inverter proposals. */
export function inverterRows(p: InverterSource): ProposalInverter[] {
  if (Array.isArray(p.inverters) && p.inverters.length) return p.inverters.map((x) => ({ brand: x.brand || "", model: x.model || "", kw: n(x.kw), qty: Math.max(1, Math.round(n(x.qty)) || 1), warranty: x.warranty || "" }));
  return [{ brand: p.inverterBrand || "", model: "", kw: n(p.inverterKw), qty: 1, warranty: p.inverterWarranty || "" }];
}

/** Inverters that are actually part of the system (included, with a size and quantity). */
export function proposalInverters(p: InverterSource): ProposalInverter[] {
  if (p.includeInverter === false) return [];
  return inverterRows(p).filter((x) => x.kw > 0 && x.qty > 0);
}

export const inverterTotalKw = (list: ProposalInverter[]) => +list.reduce((a, x) => a + x.kw * x.qty, 0).toFixed(2);

const label = (x: ProposalInverter) => [x.brand, x.model].filter(Boolean).join(" ").trim();

/** e.g. "4 × 150 kW Huawei SUN2000" or "2 × 100 kW Huawei + 1 × 50 kW Itel". */
export function inverterSummary(list: ProposalInverter[]): string {
  return list.map((x) => `${x.qty > 1 ? `${x.qty} × ` : ""}${x.kw} kW${label(x) ? ` ${label(x)}` : ""}`).join(" + ");
}

/** Keep the single-inverter fields (used by the assistant and older layouts) in step with the list. */
export function legacyInverterFields(list: ProposalInverter[]) {
  const brands = [...new Set(list.map((x) => x.brand.trim()).filter(Boolean))];
  const warranties = [...new Set(list.map((x) => x.warranty.trim()).filter(Boolean))];
  return { inverterKw: inverterTotalKw(list), inverterBrand: brands.join(" + "), inverterWarranty: warranties.join(" / ") };
}
