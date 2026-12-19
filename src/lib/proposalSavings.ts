import { computeSavings, resolveCategory, type IndustrialClass, type TariffChoice, type TariffRecord } from "@/lib/electricityTariff";

/** Monthly sun factors for Punjab (sum ≈ 11.34 → ≈ 1,531 kWh per kWp per year at 4.5 peak hours). */
export const SUN = [0.72, 0.82, 1.0, 1.1, 1.18, 1.12, 1.0, 0.98, 1.0, 0.92, 0.8, 0.7];

export const monthlyGeneration = (kw: number) => SUN.map((f) => (Number(kw) || 0) * 4.5 * 30 * f);

type SavingsInput = {
  systemKw: number;
  monthlyUnits: number[];
  netBilling: boolean;
  tariffCategory?: TariffChoice;
  customerName?: string;
  companyName?: string;
  address?: string;
  /** Percent (0–100) of units used while the sun is up; blank = typical for the connection type */
  daytimeShare?: number | null;
  /** PKR per exported unit; blank = current net billing rate */
  exportRate?: number | null;
  sanctionedKw?: number;
  mdiKw?: number;
  industrialClass?: IndustrialClass | "auto";
  /** All solar units are used on site in day time; nothing is exported */
  fullSelfUse?: boolean;
  /** PKR saved per solar unit under full self-use; blank = off-peak / normal energy rate */
  selfUseRate?: number | null;
};

/** Generation and net billing savings for a proposal, shared by the form preview and the PDF. */
export function proposalSavings(p: SavingsInput, tariff: TariffRecord) {
  const kw = Number(p.systemKw) || 0;
  const gen = monthlyGeneration(kw);
  const { category, reason } = resolveCategory(p.tariffCategory, p);
  const share = p.daytimeShare != null && String(p.daytimeShare) !== "" && Number.isFinite(Number(p.daytimeShare)) ? Number(p.daytimeShare) / 100 : undefined;
  const exportRate = p.exportRate != null && String(p.exportRate) !== "" && Number(p.exportRate) >= 0 ? Number(p.exportRate) : undefined;
  const sv = computeSavings(p.monthlyUnits || [], gen, category, tariff.rates, p.netBilling, {
    daytimeShare: share,
    exportRate,
    sanctionedKw: Number(p.sanctionedKw) || undefined,
    mdiKw: Number(p.mdiKw) || undefined,
    systemKw: kw,
    industrialClass: p.industrialClass && p.industrialClass !== "auto" ? p.industrialClass : undefined,
    fullSelfUse: p.fullSelfUse === true,
    selfUseRate: p.selfUseRate != null && String(p.selfUseRate) !== "" && Number(p.selfUseRate) > 0 ? Number(p.selfUseRate) : undefined,
  });
  const annualGen = gen.reduce((a, b) => a + b, 0);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const avgBefore = sum(sv.billBefore) / 12;
  const avgNet = sum(sv.netBill) / 12;
  const reduction = avgBefore > 0 ? Math.max(0, Math.min(100, Math.round(((avgBefore - Math.max(0, avgNet)) / avgBefore) * 100))) : 0;
  return {
    category, reason, gen, annualGen, sv, avgBefore, avgNet, reduction,
    yearSelf: sum(sv.selfUse), yearExport: sum(sv.exported), yearImport: sum(sv.imported),
  };
}
