/**
 * Pakistan electricity (DISCO / NEPRA uniform) tariff used for proposal payback.
 * Base rates are the GoP applicable uniform rates notified 12 Feb 2026 (S.R.O. 279(I)/2026).
 * The live copy is stored in the database and refreshed by the `electricity-tariff`
 * server function; the newer of the stored copy and these defaults is used.
 * Solar savings follow NEPRA (Prosumer) Regulations 2026 net billing: units used on site
 * at the moment of generation avoid the full tariff, imported units pay the full tariff and
 * exported units are bought at the national average energy purchase price.
 */

export type TariffCategory = "domestic" | "commercial" | "industrial" | "agricultural";
export type TariffChoice = TariffCategory | "auto";

export type DomesticSlab = { upTo: number | null; rate: number; fixed: number };

export type IndustrialClass = "B1" | "B2" | "B3";
/** Industrial tariff class: flat and time-of-use rates (PKR/kWh) and fixed charges. */
export type IndustrialRate = {
  flat: number;
  peak: number;
  offPeak: number;
  /** PKR per kW per month, billed on the higher of 25% sanctioned load or MDI */
  fixedPerKw: number;
  /** Flat PKR per month (B-1) */
  fixedMonthly: number;
};

export type TariffRates = {
  domesticProtected: DomesticSlab[];
  domesticUnprotected: DomesticSlab[];
  commercial: number;
  industrial: number;
  agricultural: number;
  /** Fuel price adjustment + quarterly adjustment, PKR per unit */
  fpa: number;
  /** GST percent */
  gst: number;
  /** Electricity duty percent of energy charge */
  electricityDuty: number;
  /** Rate DISCO pays for exported units under net billing (NAEPP), PKR per unit */
  exportRate: number;
  /** Industrial B-1/B-2/B-3 time-of-use rates and fixed charges */
  industrialClasses?: Record<IndustrialClass, IndustrialRate>;
};

export type TariffRecord = {
  rates: TariffRates;
  source: string;
  effectiveLabel: string;
  updatedAt: string;
  /** ISO date the rates took effect, used to prefer the newest copy */
  effectiveDate?: string;
};

export const DEFAULT_INDUSTRIAL: Record<IndustrialClass, IndustrialRate> = {
  B1: { flat: 26.23, peak: 35.74, offPeak: 25.48, fixedPerKw: 0, fixedMonthly: 1000 },
  B2: { flat: 26.16, peak: 35.68, offPeak: 22.83, fixedPerKw: 1250, fixedMonthly: 0 },
  B3: { flat: 27.0, peak: 35.68, offPeak: 23.67, fixedPerKw: 1250, fixedMonthly: 0 },
};

export const INDUSTRIAL_CLASS_LABEL: Record<IndustrialClass, string> = {
  B1: "B-1 (up to 25 kW)",
  B2: "B-2 (25–500 kW, 400 V)",
  B3: "B-3 (11/33 kV, up to 5 MW)",
};

export const DEFAULT_TARIFF: TariffRecord = {
  rates: {
    domesticProtected: [
      { upTo: 100, rate: 10.54, fixed: 0 },
      { upTo: 200, rate: 13.01, fixed: 0 },
    ],
    domesticUnprotected: [
      { upTo: 100, rate: 22.44, fixed: 0 },
      { upTo: 200, rate: 28.91, fixed: 0 },
      { upTo: 300, rate: 33.1, fixed: 0 },
      { upTo: 400, rate: 36.46, fixed: 200 },
      { upTo: 500, rate: 38.95, fixed: 400 },
      { upTo: 600, rate: 40.22, fixed: 600 },
      { upTo: 700, rate: 41.85, fixed: 800 },
      { upTo: null, rate: 47.2, fixed: 1000 },
    ],
    commercial: 37.44,
    industrial: 26.16,
    agricultural: 32.22,
    fpa: 2.0,
    gst: 18,
    electricityDuty: 1.5,
    exportRate: 8.13,
    industrialClasses: DEFAULT_INDUSTRIAL,
  },
  source: "NEPRA / GoP uniform tariff, S.R.O. 279(I)/2026 (built-in)",
  effectiveLabel: "12 Feb 2026",
  updatedAt: "2026-02-12",
  effectiveDate: "2026-02-12",
};

/** Net billing export (buy-back) rate, NEPRA NAEPP 2026. */
export const NET_BILLING_EXPORT_RATE = 8.13;
/** Evening peak window is 4 of 24 hours; solar never offsets it. */
export const PEAK_SHARE = 4 / 24;
/** Typical share of a customer's units used while the sun is up. */
export const DEFAULT_DAYTIME_SHARE: Record<TariffCategory, number> = {
  domestic: 0.35,
  commercial: 0.6,
  industrial: 0.5,
  agricultural: 0.8,
};

function effectiveTime(t: Pick<TariffRecord, "effectiveDate" | "effectiveLabel">): number {
  const d = Date.parse(t.effectiveDate || t.effectiveLabel || "");
  return Number.isFinite(d) ? d : 0;
}

/** Use whichever copy took effect later; fill missing newer fields from the defaults. */
export function newestTariff(stored: TariffRecord | null | undefined, builtIn: TariffRecord = DEFAULT_TARIFF): TariffRecord {
  if (!stored) return builtIn;
  if (effectiveTime(stored) < effectiveTime(builtIn)) return builtIn;
  return { ...stored, rates: { ...builtIn.rates, ...stored.rates, industrialClasses: stored.rates.industrialClasses ?? builtIn.rates.industrialClasses } };
}

/** Industrial class from sanctioned load (or system size when unknown). */
export function industrialClass(sanctionedKw?: number, systemKw?: number): IndustrialClass {
  const kw = Number(sanctionedKw) || Number(systemKw) || 0;
  if (kw > 0 && kw <= 25) return "B1";
  if (kw > 500) return "B3";
  return "B2";
}

export const CATEGORY_LABEL: Record<TariffCategory, string> = {
  domestic: "Domestic (Residential)",
  commercial: "Commercial",
  industrial: "Industrial",
  agricultural: "Agricultural (Tube-well)",
};

const KEYWORDS: [TariffCategory, RegExp][] = [
  ["agricultural", /\b(tube[\s-]?well|tubewell|farm|farms|agri\w*|zarai|khet|dera|orchard|nursery|irrigation|livestock|dairy farm)\b/i],
  ["industrial", /\b(mill|mills|factory|industr\w*|plant|cold storage|ice factory|textile|steel|foundry|manufactur\w*|processing|weaving|poultry)\b/i],
  ["commercial", /\b(shop|store|plaza|market|mall|mart|hospital|medical|clinic|pharmacy|school|college|academy|universit\w*|hotel|restaurant|cafe|office|bank|petrol|filling station|traders|trading|enterprises?|center|centre|complex|showroom|bakery|marriage hall|mosque|masjid|madrasa)\b/i],
];

/** Guess the customer's electricity category from their name/address and system size. */
export function detectCategory(p: {
  customerName?: string;
  companyName?: string;
  address?: string;
  systemKw?: number;
  monthlyUnits?: number[];
}): { category: TariffCategory; reason: string } {
  const text = [p.companyName, p.customerName, p.address].filter(Boolean).join(" ");
  for (const [cat, re] of KEYWORDS) {
    const m = text.match(re);
    if (m) return { category: cat, reason: `name/address mentions "${m[0]}"` };
  }
  const kw = Number(p.systemKw) || 0;
  const units = (p.monthlyUnits || []).map((u) => Number(u) || 0);
  const avg = units.length ? units.reduce((a, b) => a + b, 0) / units.length : 0;
  if (kw >= 40 || avg >= 5000) return { category: "industrial", reason: `large load (${kw} kW, ~${Math.round(avg)} units/month)` };
  if (kw >= 20 || avg >= 2000) return { category: "commercial", reason: `high load (${kw} kW, ~${Math.round(avg)} units/month)` };
  return { category: "domestic", reason: "home-size load" };
}

export function resolveCategory(choice: TariffChoice | undefined, p: Parameters<typeof detectCategory>[0]) {
  if (choice && choice !== "auto") return { category: choice, reason: "selected manually" };
  return detectCategory(p);
}

/** Monthly bill in PKR (energy + FPA + duty + GST) for a number of units. */
export function monthlyBill(units: number, category: TariffCategory, r: TariffRates): number {
  const u = Math.max(0, Math.round(units));
  if (u === 0) return 0;
  let energy = 0;
  let fixed = 0;
  if (category === "domestic") {
    if (u <= 200) {
      // Up to 200 units: telescopic slabs (first 100 at slab-1, rest at slab-2)
      let prev = 0;
      for (const s of r.domesticUnprotected) {
        const cap = s.upTo ?? Infinity;
        if (u <= prev) break;
        energy += (Math.min(u, cap) - prev) * s.rate;
        prev = cap;
        if (cap >= 200) break;
      }
    } else {
      // Above 200 units: all units at the slab reached (non-telescopic) + slab fixed charge
      const slab = r.domesticUnprotected.find((s) => s.upTo === null || u <= s.upTo) ?? r.domesticUnprotected[r.domesticUnprotected.length - 1];
      energy = u * slab.rate;
      fixed = slab.fixed;
    }
  } else {
    energy = u * r[category];
  }
  const fpa = u * r.fpa;
  const duty = energy * (r.electricityDuty / 100);
  const beforeTax = energy + fixed + fpa + duty;
  return beforeTax * (1 + r.gst / 100);
}

export type SavingsOptions = {
  /** Share (0–1) of consumption that happens while solar is generating */
  daytimeShare?: number;
  /** PKR per exported unit; defaults to the tariff's net billing rate */
  exportRate?: number;
  sanctionedKw?: number;
  /** Maximum demand indicator, kW */
  mdiKw?: number;
  systemKw?: number;
  industrialClass?: IndustrialClass;
  /** Every solar unit is used on site (day-time load larger than generation); nothing is exported */
  fullSelfUse?: boolean;
  /** PKR saved per solar unit under full self-use; defaults to the off-peak / normal energy rate */
  selfUseRate?: number;
};

export type SavingsResult = {
  category: TariffCategory;
  billBefore: number[];
  /** Bill for the units still imported from the grid (fixed charges included) */
  billAfter: number[];
  exportCredit: number[];
  /** billAfter − exportCredit; negative means credit in the customer's favour */
  netBill: number[];
  selfUse: number[];
  exported: number[];
  imported: number[];
  yearSave: number;
  monthSave: number;
  /** Average all-in PKR per unit the customer pays today */
  avgRate: number;
  exportRate: number;
  daytimeShare: number;
  /** Fixed / MDI charges per month, unchanged by solar */
  fixedMonthly: number;
  /** Industrial only: class and whether time-of-use pricing was applied */
  industrialClass?: IndustrialClass;
  timeOfUse: boolean;
  /** True when all generation is counted as used on site with zero export */
  fullSelfUse?: boolean;
};

type Pricing = { tou: boolean; peak: number; offPeak: number; flat: number; fixed: number; cls?: IndustrialClass };

function pricing(category: TariffCategory, r: TariffRates, o: SavingsOptions): Pricing {
  if (category !== "industrial") return { tou: false, peak: 0, offPeak: 0, flat: 0, fixed: 0 };
  const cls = o.industrialClass ?? industrialClass(o.sanctionedKw, o.systemKw);
  const c = (r.industrialClasses ?? DEFAULT_INDUSTRIAL)[cls];
  const billedKw = Math.max((Number(o.sanctionedKw) || 0) * 0.25, Number(o.mdiKw) || 0);
  const fixed = c.fixedMonthly + c.fixedPerKw * billedKw;
  return { tou: cls !== "B1", peak: c.peak, offPeak: c.offPeak, flat: c.flat, fixed, cls };
}

/** Bill for given units split into peak / off-peak, with FPA, duty and GST. */
function billUnits(peakUnits: number, offUnits: number, category: TariffCategory, r: TariffRates, pr: Pricing): number {
  const u = Math.max(0, peakUnits) + Math.max(0, offUnits);
  if (category !== "industrial") return monthlyBill(u, category, r);
  const energy = pr.tou ? Math.max(0, peakUnits) * pr.peak + Math.max(0, offUnits) * pr.offPeak : u * pr.flat;
  const duty = energy * (r.electricityDuty / 100);
  return (energy + pr.fixed + u * r.fpa + duty) * (1 + r.gst / 100);
}

/**
 * Net billing savings per month. Solar first covers day-time use (avoiding the off-peak /
 * normal rate); the rest is exported at the buy-back rate. Evening peak units and night
 * units are still bought from the grid at the full tariff, and fixed charges stay.
 */
export function computeSavings(
  monthlyUnits: number[],
  genMonthly: number[],
  category: TariffCategory,
  r: TariffRates,
  netBilling: boolean,
  opts: SavingsOptions = {}
): SavingsResult {
  const share = Math.min(1, Math.max(0, opts.daytimeShare ?? DEFAULT_DAYTIME_SHARE[category]));
  const exportRate = opts.exportRate != null && opts.exportRate >= 0 && Number.isFinite(opts.exportRate) ? opts.exportRate : r.exportRate;
  const pr = pricing(category, r, opts);
  const peakShare = pr.tou ? PEAK_SHARE : 0;
  const gen = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(genMonthly[i]) || 0));
  const usage = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(monthlyUnits[i]) || 0));
  const base = { category, exportRate, daytimeShare: share, fixedMonthly: pr.fixed, industrialClass: pr.cls, timeOfUse: pr.tou };
  if (opts.fullSelfUse) {
    // The bill does not show the real day-time load (e.g. a factory running on generators or a new line):
    // every solar unit replaces a grid unit at the normal energy rate and nothing is exported.
    const avgUnits = usage.reduce((a, b) => a + b, 0) / 12;
    const slab = r.domesticUnprotected.find((s) => s.upTo === null || (avgUnits || 500) <= s.upTo) ?? r.domesticUnprotected[r.domesticUnprotected.length - 1];
    const normal = category === "industrial" ? (pr.tou ? pr.offPeak : pr.flat) : category === "domestic" ? slab.rate : r[category];
    const rate = opts.selfUseRate != null && opts.selfUseRate > 0 && Number.isFinite(opts.selfUseRate) ? opts.selfUseRate : normal;
    const zero = gen.map(() => 0);
    const saving = gen.map((g) => g * rate);
    const hasUsage = usage.some((u) => u > 0);
    const peak = pr.tou ? PEAK_SHARE : 0;
    const billBefore = hasUsage ? usage.map((u) => billUnits(u * peak, u * (1 - peak), category, r, pr)) : saving;
    const billAfter = billBefore.map((b, i) => Math.max(0, b - saving[i]));
    // Whole units × rate, so the printed "units × rate" matches the saving to the rupee
    const yearSave = Math.round(Math.round(gen.reduce((a, b) => a + b, 0)) * rate);
    return { ...base, fullSelfUse: true, daytimeShare: 1, billBefore, billAfter, exportCredit: zero, netBill: billAfter, selfUse: gen, exported: zero, imported: zero, yearSave, monthSave: Math.round(yearSave / 12), avgRate: rate };
  }
  if (!usage.some((u) => u > 0)) {
    const typical = category === "domestic" ? 500 : 2000;
    const rate = (billUnits(typical * peakShare, typical * (1 - peakShare), category, r, pr) - pr.fixed * (1 + r.gst / 100)) / typical;
    const selfUse = gen.map((g) => g * share);
    const exported = gen.map((g, i) => (netBilling ? g - selfUse[i] : 0));
    const exportCredit = exported.map((e) => e * exportRate);
    const before = selfUse.map((s, i) => s * rate + exportCredit[i]);
    const yearSave = Math.round(before.reduce((a, b) => a + b, 0));
    const zero = gen.map(() => 0);
    return { ...base, billBefore: before, billAfter: zero, exportCredit, netBill: zero, selfUse, exported, imported: zero, yearSave, monthSave: Math.round(yearSave / 12), avgRate: rate };
  }
  const billBefore: number[] = [], billAfter: number[] = [], exportCredit: number[] = [], netBill: number[] = [];
  const selfUse: number[] = [], exported: number[] = [], imported: number[] = [];
  usage.forEach((u, i) => {
    const peakU = u * peakShare;
    const offU = u - peakU;
    const self = Math.min(gen[i], u * share, offU);
    const exp = netBilling ? gen[i] - self : 0;
    const before = billUnits(peakU, offU, category, r, pr);
    const after = billUnits(peakU, offU - self, category, r, pr);
    const credit = exp * exportRate;
    billBefore.push(before); billAfter.push(after); exportCredit.push(credit); netBill.push(after - credit);
    selfUse.push(self); exported.push(exp); imported.push(u - self);
  });
  const yearSave = Math.round(billBefore.reduce((a, b, i) => a + b - billAfter[i] + exportCredit[i], 0));
  const totalUnits = usage.reduce((a, b) => a + b, 0);
  const avgRate = billBefore.reduce((a, b) => a + b, 0) / totalUnits;
  return { ...base, billBefore, billAfter, exportCredit, netBill, selfUse, exported, imported, yearSave, monthSave: Math.round(yearSave / 12), avgRate };
}

/** Basic sanity check for rates coming from the server. */
export function isValidRates(r: unknown): r is TariffRates {
  if (!r || typeof r !== "object") return false;
  const x = r as TariffRates;
  const ok = (n: unknown, lo: number, hi: number) => typeof n === "number" && n >= lo && n <= hi;
  const slabsOk = (s: unknown) => Array.isArray(s) && s.length > 0 && s.every((v) => v && ok(v.rate, 1, 200));
  return slabsOk(x.domesticProtected) && slabsOk(x.domesticUnprotected) && ok(x.commercial, 5, 200) && ok(x.industrial, 5, 200) && ok(x.agricultural, 3, 200) && ok(x.fpa, -20, 30) && ok(x.gst, 0, 40) && ok(x.electricityDuty, 0, 10) && ok(x.exportRate, 0, 100);
}
