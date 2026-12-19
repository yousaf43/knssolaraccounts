import type { Proposal } from "@/pages/Proposals";
import { proposalTimeline, quotationPricing, scaleSchedule } from "@/lib/proposalOptions";
import { printableProductFacts } from "@/lib/productSpecs";
import ppibLogo from "@/assets/proposal/ppib-logo.png.asset.json";
import { proposalCoverImage, proposalProjects } from "@/lib/proposalImagery";
import { CATEGORY_LABEL, DEFAULT_TARIFF, INDUSTRIAL_CLASS_LABEL, type TariffRecord } from "@/lib/electricityTariff";
import { proposalSavings } from "@/lib/proposalSavings";
import { inverterSummary, inverterTotalKw, proposalInverters } from "@/lib/proposalInverters";
import { proposalPaymentMethod } from "@/lib/proposalPayment";

/** Proposal print layout modelled on the supplied K&S reference PDF (navy bands, amber/orange/teal cards, cream panels). */
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n0 = (n: number) => Math.round(n || 0).toLocaleString("en-PK");
const pkr = (n: number) => `PKR ${n0(n)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PHONE = "0328-0454939 | 0312-7973333";
const ADDR = "Basement Ramzan Plaza, College Road, Bhakkar";

export function referenceProposalHtml(
  p: Proposal,
  company: { name: string; address: string; phone: string; email: string; logoUrl: string },
  formatDate: (d: string | Date) => string,
  _projects: { title: string; customer: string; date: string; detail: string }[] = [],
  tariff: TariffRecord = DEFAULT_TARIFF,
  datasheets: { title: string; image: string }[] = []
) {
  void company;
  const pricing = quotationPricing(p);
  const kw = Number(p.systemKw) || 0;
  const type = p.systemType === "hybrid" ? "Hybrid" : p.systemType === "off-grid" ? "Off-Grid" : "On-Grid";
  const invs = proposalInverters(p);
  const hasInv = invs.length > 0;
  const invKw = inverterTotalKw(invs);
  const invText = inverterSummary(invs);
  const bat = p.battery;
  const batKwh = bat ? bat.units * bat.kwhEach : 0;
  const units = Array.from({ length: 12 }, (_, i) => Number(p.monthlyUnits?.[i]) || 0);
  const annualUnits = units.reduce((a, b) => a + b, 0);
  const hasUsage = annualUnits > 0;
  const avgUnits = annualUnits / 12;
  const est = proposalSavings({ ...p, systemKw: kw, monthlyUnits: units }, tariff);
  const { gen, annualGen, category, sv, avgBefore, reduction } = est;
  const avgAfter = Math.max(0, est.avgNet);
  const coverImage = proposalCoverImage(category);
  const tariffLabel = `${CATEGORY_LABEL[category] || category}${sv.industrialClass ? ` ${INDUSTRIAL_CLASS_LABEL[sv.industrialClass]}` : ""}`;
  const rateText = sv.industrialClass
    ? sv.timeOfUse
      ? `Peak PKR ${tariff.rates.industrialClasses?.[sv.industrialClass]?.peak ?? "—"} / off-peak PKR ${tariff.rates.industrialClasses?.[sv.industrialClass]?.offPeak ?? "—"} per unit`
      : `PKR ${tariff.rates.industrialClasses?.[sv.industrialClass]?.flat ?? tariff.rates.industrial} per unit`
    : `About PKR ${(sv.avgRate || 0).toFixed(1)} per unit all-in`;
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
  const total = pricing.total || 0;
  const yearSave = sv.yearSave || 0;
  const payback = yearSave > 0 ? total / yearSave : 0;
  const full = sv.fullSelfUse === true;
  const DEG = 0.005, ESC = 0, OM = p.omOptional ? 0 : 0.01;
  const timeline = proposalTimeline(p);
  let cum = -total, life = 0, pbYear = 0;
  const cash: number[] = [cum];
  for (let y = 1; y <= 25; y++) {
    const s = yearSave * Math.pow(1 + ESC, y - 1) * Math.pow(1 - DEG, y - 1) - total * OM;
    life += s; cum += s; cash.push(cum);
    if (!pbYear && cum >= 0) pbYear = y;
  }
  // Without a yearly O&M cost the cash payback is shown to one decimal, between the two years it falls in
  const cashPb = pbYear ? (OM ? `${pbYear} yrs` : `${(pbYear - 1 + -cash[pbYear - 1] / (cash[pbYear] - cash[pbYear - 1])).toFixed(1)} yrs`) : "—";
  const roi = total ? ((life - total) / total) * 100 : 0;
  const lifeGen = Array.from({ length: 25 }, (_, y) => annualGen * Math.pow(1 - DEG, y)).reduce((a, b) => a + b, 0);
  const lcoe = lifeGen ? (total * (1 + OM * 25)) / lifeGen : 0;
  const co2 = annualGen * 0.5 / 1000;
  const yieldSpec = kw ? annualGen / kw : 0;
  const cuf = kw ? (annualGen / (kw * 8760)) * 100 : 0;
  const valid = p.date ? new Date(new Date(p.date).getTime() + p.validDays * 86400000) : null;
  const site = [p.address, p.city].filter(Boolean).join(", ") || "—";
  const client = p.companyName ? `${p.customerName} / ${p.companyName}` : p.customerName;
  const preparedBy = [p.signedName || p.salesExec, p.signedTitle].filter(Boolean).join(", ") || "K&S Solar Energy";
  const panelKw = (p.panelQty * p.panelWatt) / 1000;
  const pbTxt = payback ? payback.toFixed(1) : "—";

  const head = (t: string, s: string) => `<header class="hd"><h1>${t}</h1><span>${s}</span></header><div class="stripe"><i></i><i></i><i></i></div>`;
  const foot = (left = "knssolar.com.pk | @KSSolarEnergy") => `<footer class="ft"><span>${left}</span><span>${PHONE}</span></footer>`;
  const page = (t: string, s: string, body: string, cls = "") => `<section class="pg ${cls}">${head(t, s)}<div class="bd">${body}</div>${foot()}</section>`;
  const card = (v: string, l: string, c: string) => `<div class="cd ${c}"><b>${v}</b><span>${l}</span></div>`;
  const box = (t: string, d: string, c: string) => `<div class="bx ${c}"><b>${t}</b><span>${d}</span></div>`;
  const h2 = (t: string, c = "or") => `<h2 class="${c}">${t}</h2>`;
  const tbl = (cols: string[], rows: string[][], cls = "") => `<table class="${cls}"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

  // Monthly yield bars
  const maxG = Math.max(...gen, 1);
  const bars = `<svg viewBox="0 0 560 170" width="100%">${gen.map((g, i) => { const h = (g / maxG) * 120, x = 18 + i * 45; return `<rect x="${x}" y="${140 - h}" width="30" height="${h}" rx="2" fill="${i === 5 || i === 4 ? "#C2410C" : "#F5A623"}"/><text x="${x + 15}" y="${134 - h}" font-size="9" text-anchor="middle" fill="#13294B" font-weight="600">${n0(g)}</text><text x="${x + 15}" y="156" font-size="9" text-anchor="middle" fill="#6B7280">${MONTHS[i]}</text>`; }).join("")}<line x1="10" y1="140" x2="555" y2="140" stroke="#E8DFCF"/></svg>`;
  // Cumulative cash flow
  const mn = Math.min(...cash), mx = Math.max(...cash, 1);
  const cx = (y: number) => 50 + y * 19.6, cy = (v: number) => 170 - ((v - mn) / (mx - mn || 1)) * 150;
  const fk = (v: number) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(0) + "k" : n0(v));
  const cashSvg = `<svg viewBox="0 0 560 195" width="100%">${[0, 1, 2, 3, 4].map((k) => { const v = mn + ((mx - mn) / 4) * k; return `<line x1="50" y1="${cy(v)}" x2="545" y2="${cy(v)}" stroke="#EEE6D8"/><text x="44" y="${cy(v) + 3}" font-size="8" text-anchor="end" fill="#6B7280">${fk(v)}</text>`; }).join("")}<line x1="50" y1="${cy(0)}" x2="545" y2="${cy(0)}" stroke="#13294B" stroke-dasharray="3 3"/><path d="${cash.map((v, y) => `${y ? "L" : "M"}${cx(y)},${cy(v)}`).join(" ")}" fill="none" stroke="#0F766E" stroke-width="2.4"/>${pbYear ? `<circle cx="${cx(pbYear)}" cy="${cy(cash[pbYear])}" r="4" fill="#C2410C"/><text x="${cx(pbYear) + 7}" y="${cy(cash[pbYear]) - 6}" font-size="9" font-weight="700" fill="#C2410C">Payback ≈ ${pbTxt} yrs</text>` : ""}${[0, 5, 10, 15, 20, 25].map((y) => `<text x="${cx(y)}" y="188" font-size="8" text-anchor="middle" fill="#6B7280">Year ${y}</text>`).join("")}</svg>`;

  const equip = [
    box(`${esc(p.panelBrand)} Solar Panel`, `${p.panelQty} × ${p.panelWatt} Wp = ${panelKw.toFixed(2)} kWp<br>Warranty: ${esc(p.panelWarranty)}`, "am"),
    ...invs.map((x) => box(`${esc([x.brand, x.model].filter(Boolean).join(" ") || "")} Inverter`, `${x.qty > 1 ? `${x.qty} × ` : ""}${x.kw} kW ${type}${x.qty > 1 ? ` = ${+(x.kw * x.qty).toFixed(2)} kW` : ""}<br>Warranty: ${esc(x.warranty)}`, "orb")),
    bat ? box(`${esc(bat.brand)} Battery`, `${esc(bat.model)} ${esc(bat.type)}<br>${bat.units} × ${bat.kwhEach} kWh = ${batKwh.toFixed(1)} kWh<br>Warranty: ${esc(bat.warranty)}`, "tlb") : "",
  ].join("");
  const flow = [`<div class="fl am">Solar Panels<small>${p.panelQty} × ${p.panelWatt} Wp</small></div>`, hasInv ? `<div class="fl or">${invs.length > 1 || invs[0].qty > 1 ? "Inverters" : "Inverter"}<small>${esc(invs.map((x) => `${x.qty > 1 ? `${x.qty} × ` : ""}${x.kw} kW`).join(" + "))}${invs.length > 1 || invs[0].qty > 1 ? ` = ${invKw} kW` : ""}</small></div>` : "", bat ? `<div class="fl tl">Battery<small>${batKwh.toFixed(1)} kWh</small></div>` : "", `<div class="fl nv">Loads / Grid<small>${p.netBilling ? "Net billing" : "Home / Business"}</small></div>`].filter(Boolean).join('<em>→</em>');

  const facts = (it: Proposal["items"][number]) => { const f = printableProductFacts(it); return f.length ? `<div class="fx">${f.map((x) => esc(x.text)).join(" • ")}</div>` : ""; };
  const priced = !p.hideItemPrices;
  const itemRows = pricing.items.map((it) => [`<b>${esc(it.brand)}</b> ${esc(it.description)}${it.priceSource === "missing" ? '<div class="fx">Price pending confirmation</div>' : ""}${it.estimated ? '<div class="fx">Estimated — subject to site survey</div>' : ""}${facts(it)}`, `${it.qty} ${esc(it.unit)}`, ...(priced ? [n0(it.unitPrice ?? 0), n0(it.amount ?? 0)] : [])]);
  const terms = (p.terms || "").split("\n").map((t) => t.trim()).filter(Boolean);

  const warrantyRows = [["Solar panels", esc(p.panelWarranty), esc(p.panelBrand)], ...invs.map((x) => [`Inverter ${x.kw} kW${x.qty > 1 ? ` (× ${x.qty})` : ""}`, esc(x.warranty), esc(x.brand)]), ...(bat ? [["Battery", esc(bat.warranty), esc(bat.brand)]] : []), ["Installation workmanship", "1 year", "K&amp;S Solar Energy"], ["Free maintenance", "1 year", "K&amp;S Solar Energy"]];

  const abs = (u: string) => /^https?:/i.test(u) ? u : `${typeof window !== "undefined" ? window.location.origin : ""}${u}`;
  const badges = `<div class="badges">${[["/portfolio/logo-secp.png", "SECP", "Registered"], ["/portfolio/proposal/" + ppibLogo.original_filename, "PPIB", "Registered"], ["/portfolio/logo-pec.png", "PEC", "Registered"]].map(([f, a, b]) => `<div><span class="shield"><img src="${abs(f)}" alt="${a}"></span><small>${a}<br>${b}</small></div>`).join("")}</div>`;
  const cover = `<section class="pg cover">
    <div class="cbar"><img class="clogo" src="${abs("/portfolio/ks-logo-full.png")}" alt="K&amp;S Solar Energy"><i class="vline"></i><img class="crun" src="${abs("/portfolio/run-by-sun.png")}" alt="Run by Sun">${badges}</div>
    <div class="cphoto" style="background-image:url('${abs(coverImage.url)}')" role="img" aria-label="${esc(coverImage.subject)}"><div class="cshade"></div><span class="photo-caption">${coverImage.illustrative ? "Illustrative solar tube-well" : esc(coverImage.subject)}</span>
      <div class="ttl"><small>TECHNICAL &amp; FINANCIAL PROPOSAL</small><h1>Solar Energy System Proposal</h1><p>${kw} kW ${type} Solar Power System &nbsp;•&nbsp; Clean Energy • Genuine Products • Professional Service</p></div></div>
    <div class="stripe"><i></i><i></i><i></i></div>
    <div class="cfields">
      <div><small class="o">PREPARED FOR</small><b>${esc(client || "—")}</b></div><div><small class="o">SITE ADDRESS</small><b>${esc(site)}</b></div>
      <div><small class="t">PROPOSAL NO.</small><b>${esc(p.proposalNo)}</b></div><div><small class="t">DATE / VALID UNTIL</small><b>${p.date ? formatDate(p.date) : "—"} / ${valid ? formatDate(valid) : "—"}</b></div>
      <div><small class="n">PROPOSED CAPACITY</small><b>${kw} kW ${type}</b></div><div><small class="n">PREPARED BY</small><b>${esc(preparedBy)}</b></div>
    </div>
    <footer class="ft"><span>${ADDR}</span><span>${PHONE}<br>knssolar.com.pk</span></footer></section>`;

  const p2 = page("Company Profile", "K&amp;S Solar Energy | Run by Sun.", `
    <p class="lead">K&amp;S Solar Energy is a solar energy company based in Bhakkar, Punjab, operating since 2013. We design, supply, install and maintain solar power systems for homes, businesses, industries and agriculture across Punjab and Sindh.</p>
    <div class="g4">${card("2013", "Operating since", "am")}${card("SECP + PPIB", "Registered", "or")}${card("Punjab + Sindh", "Service area", "tl")}${card("1 Year", "Free maintenance", "nv")}</div>
    ${h2("Our Product Partners")}<div class="g2">${box("JA Solar", "Direct importer of JA Solar panels.", "am")}${box("Itel Energy", "Authorized dealer and sub-distributor of inverters and lithium batteries.", "tlb")}</div>
    ${h2("Our Services", "tl")}<div class="pills"><span class="am">Hybrid Systems</span><span class="or">On-Grid Systems</span><span class="tl">Off-Grid Systems</span><span class="nv">Survey, Design and Installation</span><span class="am">Net Metering</span><span class="tl">Solar Washing &amp; Maintenance</span></div>
    ${h2("Company in Numbers", "nv")}<div class="g3">${card("1000+", "Projects completed", "cr o")}${card("1+ MW", "Installed capacity", "cr t")}${card("25+", "Cities served", "cr n")}</div>
    ${h2("Featured Projects")}<div class="g2">${box("Jamil Flour Mill, Bhakkar", "1.2 Megawatt industrial system", "am")}${box("Fazal Kareem Flour Mill, Behal", "421 kW industrial system", "orb")}${box("Fatima Medical Complex, Bhakkar", "100 kW commercial system", "tlb")}${box("Mr. Jhanzab Niazi's Home, Bhakkar", "15 kW On-Grid home system", "nvb")}</div>`);

  const projectGallery = page("Our Completed Projects", "Real K&amp;S Solar Energy installations", `<div class="project-gallery">${proposalProjects.map((pr, i) => `<article class="project-photo"><div class="project-images">${pr.photos.map((url, j) => `<img src="${abs(url)}" alt="${esc(pr.title)} — ${j ? "solar panels" : "site view"}">`).join("")}</div><div class="project-info"><span class="project-index">0${i + 1}</span><div><h2>${esc(pr.title)}</h2><p>${esc(pr.place)}</p></div><b>${esc(pr.capacity)}</b></div></article>`).join("")}</div>`);

  const p3 = page("Executive Summary", "K&amp;S Solar Energy | Run by Sun.", `
    <p class="lead">K&amp;S Solar Energy proposes to design, supply, install and commission a <b>${kw} kW ${type}</b> solar power system at <b>${esc(site)}</b> for <b>${esc(client)}</b>. ${full ? "The system is sized so that its full solar output is used by your day-time load," : hasUsage ? `The system is sized against your average consumption of <b>${n0(avgUnits)} units</b> per month` : "The system is sized"} to cut your bill and protect you from future tariff increases.</p>
    ${h2("Key Figures")}<div class="g3">${full ? card(pkr(sv.monthSave), "Estimated monthly savings", "cr") : card(pkr(avgBefore), "Average monthly bill", "cr")}${card(`${kw} kW`, "Proposed system size", "am")}${card(`${n0(annualGen)} kWh`, "Estimated annual generation", "tl")}${full ? card("100%", "Estimated solar self-use", "cr") : card(`${reduction}%`, "Estimated bill reduction", "cr")}${card(pkr(total), "Total investment", "nv")}${card(`${pbTxt} years`, "Estimated payback", "or")}</div>
    ${h2("Why Choose K&amp;S Solar Energy", "tl")}<div class="g2">${box("Direct importer", "Direct importer of JA Solar panels.", "am")}${box("Authorized dealer", "Authorized dealer and sub-distributor of Itel Energy inverters and lithium batteries.", "tlb")}${box("Registered company", "SECP and PPIB registered, operating since 2013.", "orb")}${box("One year free maintenance", "After-sales support across Punjab and Sindh.", "nvb")}</div>
    ${h2("System at a Glance", "nv")}<div class="flow">${flow}</div>`);

  const p4 = page("Client and Site<br>Understanding", "Survey and Load<br>Analysis", `
    <div class="g2 top">${tbl(["Client Details", ""], [["Client", esc(p.customerName || "—")], ["Organization", esc(p.companyName || "—")], ["Contact", esc(p.phone || "—")], ["Site address", esc(site)], ["Connection", esc(CATEGORY_LABEL[category] || category)], ["Electricity provider", esc(p.disco || "—")], ["Reference no.", esc(p.proposalNo)]], "kv")}
    ${tbl(["Site Survey", ""], [["System type", type], ["Mounting", esc(p.structureType || "—")], ["Structures", String(p.structureQty || "—")], ["Earthing", p.earthing ? "Included" : "As required"], ["Net billing", p.netBilling ? "Yes" : "No"], ...(p.sanctionedKw ? [["Sanctioned load", `${p.sanctionedKw} kW`]] : []), ["Survey date", p.date ? formatDate(p.date) : "—"]], "kv")}</div>
    ${h2("Electricity Consumption")}${tbl(["Month", "Units (kWh)", "Bill (PKR)"], [...MONTHS.map((m, i) => [m, units[i] ? n0(units[i]) : "—", sv.billBefore[i] ? n0(sv.billBefore[i]) : "—"]), ["<b>Average</b>", `<b>${n0(avgUnits)}</b>`, `<b>${n0(avgBefore)}</b>`]], "sm")}
    ${h2("Client Objectives", "tl")}<div class="g3">${card("Reduce monthly electricity bill", "", "am s")}${card(bat || p.systemType !== "on-grid" ? "Backup during load-shedding" : "Protection from tariff increases", "", "tl s")}${card(p.netBilling && !full ? "Export surplus via net billing" : "Run day-time loads on solar", "", "or s")}</div>`);

  const p5 = page("Proposed Solution", `${kw} kW ${type}`, `
    <p class="lead">Based on the survey and load analysis, we recommend a <b>${kw} kW</b> system built around ${esc(p.panelBrand)} panels${hasInv ? `, ${esc(invText)} ${type.toLowerCase()} inverter${invs.length > 1 || invs[0].qty > 1 ? `s (${invKw} kW total)` : ""}` : ""}${bat ? ` and ${esc(bat.brand)} ${batKwh.toFixed(1)} kWh battery backup` : ""}.</p>
    ${h2("System Flow")}<div class="flow">${flow}</div>
    ${h2("Design Summary")}${tbl(["Parameter", "Specification"], [["DC array capacity", `${panelKw.toFixed(2)} kWp`], ["Panel configuration", `${p.panelQty} × ${p.panelWatt} Wp ${esc(p.panelBrand)}`], ...(hasInv ? [["Inverter" + (invs.length > 1 || invs[0].qty > 1 ? "s" : ""), `${esc(invText)} (${type})`], ...(invs.length > 1 || invs[0].qty > 1 ? [["Total inverter capacity", `${invKw} kW AC`], ["DC / AC ratio", invKw ? (panelKw / invKw).toFixed(2) : "—"]] : [])] : []), ...(bat ? [["Battery storage", `${bat.units} × ${bat.kwhEach} kWh ${esc(bat.type)}`]] : []), ["Mounting structure", `${esc(p.structureType || "—")} (${p.structureQty || 0} structures)`], ["DC and AC protection", "Isolators, fuses, SPD, MCB / breakers"], ["Earthing and lightning arrestor", p.earthing ? "Included" : "Optional"], ["Monitoring", "WiFi / data logger"]])}
    ${h2("Main Equipment")}<div class="g3">${equip}</div>`);

  const p6 = page("Performance and Savings", "Estimates for planning", `
    <p class="lead">The system is expected to generate about <b>${n0(annualGen)} kWh</b> in its first year. Output declines slowly as panels age and varies with season, temperature, dust and cloud cover.</p>
    ${full ? `${h2("Monthly Savings Estimate")}<div class="g2">${card(pkr(sv.monthSave), "Estimated monthly savings", "nv big")}${card(`PKR ${sv.avgRate.toFixed(2)}`, "Grid rate saved per solar unit", "am big")}</div>
    ${h2("How Solar Units Are Used", "nv")}${tbl(["Units per year", "kWh", "Share", "Value"], [["Used on site while the sun is up", n0(annualGen), "100%", `Saves PKR ${sv.avgRate.toFixed(2)} per unit`], ["Exported to the grid", "0", "0%", "No export assumed"]])}` : `${h2("Monthly Bill: Before and After")}<div class="g2">${card(pkr(avgBefore), "Current average bill", "nv big")}${card(pkr(avgAfter), p.netBilling ? "Estimated bill after solar and export credit" : "Estimated bill after solar", "am big")}</div>`}
    ${hasUsage && !full ? `${h2(p.netBilling ? "How Solar Units Are Used (Net Billing)" : "How Solar Units Are Used", "nv")}${tbl(["Units per year", "kWh", "Share", "Value"], [["Used on site while the sun is up", n0(est.yearSelf), pct(est.yearSelf, annualGen), "Saves the full tariff"], ...(p.netBilling ? [["Exported to the grid", n0(est.yearExport), pct(est.yearExport, annualGen), `PKR ${sv.exportRate} per unit (${pkr(est.yearExport * sv.exportRate)}/yr)`]] : [["Not used (no net billing)", n0(annualGen - est.yearSelf), pct(annualGen - est.yearSelf, annualGen), "No credit"]]), ["Still bought from the grid (night and evening peak)", n0(est.yearImport), pct(est.yearImport, annualUnits) + " of use", tariffLabel]])}` : ""}
    ${h2("Expected Generation", "tl")}${tbl(["Parameter", "Value"], [["Average daily generation", `${n0(annualGen / 365)} kWh`], ["Average monthly generation", `${n0(annualGen / 12)} kWh`], ["Annual generation (Year 1)", `${n0(annualGen)} kWh`], ...(full ? [] : [["Solar coverage of consumption", hasUsage ? `${Math.min(100, Math.round((annualGen / annualUnits) * 100))}%` : "—"]]), ["Annual panel degradation", "0.5%"], ["25-year cumulative generation", `${n0(lifeGen)} kWh`]])}
    ${h2("Return on Investment")}<div class="g4">${card(pkr(sv.monthSave), "Monthly savings", "cr")}${card(pkr(yearSave), "Annual savings", "am")}${card(`${pbTxt} years`, "Payback period", "tl")}${card(pkr(life), "25-year savings", "or")}</div>
    <p class="note">${full ? `Savings assume every solar unit is used on site in day time at PKR ${sv.avgRate.toFixed(2)} per unit (${esc(tariffLabel)}), with no export to the grid. ` : `Savings depend on tariff (${esc(tariffLabel)}), day-time consumption (${Math.round(sv.daytimeShare * 100)}% assumed) and net billing terms at the time of operation. `}${sv.fixedMonthly > 0 ? `Fixed / MDI charges of about ${pkr(sv.fixedMonthly)} per month (before tax) are not reduced by solar. ` : ""}Figures are estimates, not guarantees.</p>`);

  const p7 = page("Energy Yield and Impact", "Estimates for planning", `
    <p class="lead">Energy yield is estimated using site irradiance for Punjab, tilt, shading and typical system losses.</p>
    ${h2("Monthly Energy Profile (kWh)")}${bars}
    ${h2("Yield Indicators", "tl")}<div class="g4">${card(n0(yieldSpec), "Specific yield, kWh/kWp/year", "am")}${card("80%", "Performance ratio", "cr")}${card(`${cuf.toFixed(1)}%`, "Capacity utilisation factor", "tl")}${card(`${n0(annualGen)} kWh`, "Year-1 generation", "nv")}</div>
    ${tbl(["Confidence level", "Annual yield", "Meaning"], [["P50", `${n0(annualGen)} kWh`, "Exceeded in 50% of years"], ["P90", `${n0(annualGen * 0.92)} kWh`, "Exceeded in 90% of years"], ["Total system losses", "≈ 20%", "Soiling, temperature, wiring, inverter"]])}
    ${h2("Environmental Impact", "tl")}<div class="g4">${card(`${co2.toFixed(1)} t`, "CO₂ avoided per year", "tl")}${card(`${(co2 * 25).toFixed(0)} t`, "CO₂ avoided over 25 years", "cr")}${card(n0(co2 * 45), "Equivalent trees planted", "am")}${card("0.5", "Grid factor, kgCO₂/kWh", "nv")}</div>
    <p class="note">Supports UN Sustainable Development Goals 7 (Affordable and Clean Energy) and 13 (Climate Action).</p>`);

  const p8 = page("Financial Analysis", "25-year view", `
    ${h2("Cumulative Cash Flow and Payback")}${cashSvg}
    <p class="note">Illustrative model: ${full ? `100% day-time self-use at PKR ${sv.avgRate.toFixed(2)}/unit` : `current tariff${p.netBilling ? `, net billing export at PKR ${sv.exportRate}/unit` : ""}`}, panel degradation 0.5% per year${OM ? ", O&amp;M 1% of cost per year" : ""}.</p>
    <div class="g4">${card(`${pbTxt} yrs`, "Simple payback", "am")}${card(cashPb, OM ? "Cash payback incl. O&amp;M" : "Cash payback", "cr")}${card(`${n0(roi)}%`, "25-year ROI", "tl")}${card(pkr(life - total), "Net 25-year gain", "nv")}${card(`PKR ${lcoe.toFixed(1)}`, "LCOE per kWh", "or")}${card(pkr(yearSave), "Year-1 savings", "am")}${card(pkr(sv.monthSave), "Monthly savings", "cr")}${full ? card(`PKR ${sv.avgRate.toFixed(2)}`, "Grid rate saved per unit", "tl") : card(`PKR ${(sv.avgRate || 0).toFixed(1)}`, "Avg grid rate per unit", "tl")}</div>
    ${h2("Assumptions")}${tbl(["Assumption", "Value"], [["Analysis period", "25 years"], ["Panel degradation", "0.5% per year"], ["Annual O&amp;M cost", OM ? "1% of system cost" : "1% of system cost (optional O&amp;M, not included)"], ["Tariff category", esc(tariffLabel)], ["Grid rate", esc(rateText)], ...(sv.fixedMonthly > 0 ? [["Fixed / MDI charges", `${pkr(sv.fixedMonthly)} per month, unchanged by solar`]] : []), ...(full ? [["Day-time use", "100% of solar output used on site"], ["Grid rate saved", `PKR ${sv.avgRate.toFixed(2)} per unit`], ["Export (buy-back) rate", "Not applicable (100% self-use assumed)"]] : [["Day-time use", `${Math.round(sv.daytimeShare * 100)}% of consumption`], ["Billing method", p.netBilling ? "Net billing (NEPRA Prosumer Regulations 2026)" : "Self-consumption only"], ...(p.netBilling ? [["Export (buy-back) rate", `PKR ${sv.exportRate} per unit`]] : [])]), ["Tariff source", esc(`${tariff.source}${tariff.effectiveLabel ? `, ${tariff.effectiveLabel}` : ""}`)]])}`);

  const p9 = `<section class="pg auto">${head("Commercial Offer", `Quotation No. ${esc(p.proposalNo)}`)}<div class="bd">
    ${tbl(priced ? ["Item", "Qty", "Unit (PKR)", "Amount (PKR)"] : ["Item", "Qty"], itemRows, "qt")}
    ${pricing.discount > 0 ? `<div class="subtot"><div><span>Subtotal</span><b>${pkr(pricing.subtotal)}</b></div><div class="disc"><span>Discount</span><b>− ${pkr(pricing.discount)}</b></div></div>` : ""}
    <div class="totbar"><span>${pricing.discount > 0 ? "Total Investment after Discount" : "Total Investment"}</span><b>${pkr(total)}</b></div>
    ${h2("Payment Terms")}<div class="g2 pay">${card("100%", "Full payment in advance with order", "pa")}${card(esc(proposalPaymentMethod(p.paymentMethod)), "Payment method", "pd")}</div>
    ${p.delivery ? `<p class="note"><b>Delivery:</b> ${esc(p.delivery)}</p>` : ""}
    ${terms.length ? `${h2("Terms and Conditions", "nv")}<ol class="kt">${terms.map((t) => `<li${t.startsWith("!") ? ' class="red"' : ""}>${esc(t.replace(/^!\s*/, ""))}</li>`).join("")}</ol>` : ""}
    <div class="sig"><div>For the Client: ${esc(p.customerName)}, Date</div><div>For K&amp;S Solar Energy: ${esc(preparedBy)}${p.signedPhone ? ` (${esc(p.signedPhone)})` : ""}</div></div>
  </div>${foot()}</section>`;

  const gRows: [string, number, number, string][] = [["Contract and advance", 0, 1, "am"], ["Design and approvals", 1, 2, "or"], ["Procurement and shipping", 1, 3, "tl"], ["Civil works and structure", 3, 2, "nv"], ["Panels and electrical install", 4, 2, "am"], ["Testing and commissioning", 6, 1, "or"], ["Grid connection / net metering", 6, 4, "tl"], ["Handover and training", 10, 1, "nv"]];
  const gSteps = timeline ? timeline.count : 12;
  const gLetter = timeline?.unit === "days" ? "D" : "W";
  const gantt = `<table class="gt${gSteps > 16 ? " tight" : ""}"><thead><tr><th>Activity</th>${Array.from({ length: gSteps }, (_, i) => `<th>${gSteps > 16 ? "" : gLetter}${i + 1}</th>`).join("")}</tr></thead><tbody>${(timeline ? scaleSchedule(gRows, gSteps) : gRows).map(([l, s, d, c]) => `<tr><td>${l}</td>${Array.from({ length: gSteps }, (_, i) => `<td>${i >= s && i < s + d ? `<i class="${c}"></i>` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const p10 = page("Delivery and Operations", "Schedule, O&amp;M and risks", `
    ${h2("Project Schedule")}${gantt}<p class="note">${timeline ? `Project completion in about <b>${timeline.label}</b> after the advance payment${gSteps > 16 ? ` (columns show each ${timeline.unit.slice(0, -1)})` : ""}` : "Indicative 12-week plan"}; the final schedule is confirmed at contract signing.</p>
    ${h2(p.omOptional ? "Operations and Maintenance (Optional)" : "Operations and Maintenance", "tl")}${p.omOptional ? `<p class="note"><b>Optional service:</b> not included in the Total Investment. Available on request and quoted separately.</p>` : ""}${tbl(["Service", "Frequency"], [["Module cleaning", "Every 2–3 weeks, by site dust level"], ["Electrical and structural inspection", "Quarterly"], [bat ? "Inverter and battery health check" : "Inverter health check", "Semi-annual"], ["Remote performance monitoring", "Continuous"], ["Fault response time", "24–48 hours"]])}
    ${h2("Key Risks and Mitigation")}${tbl(["Risk", "Mitigation"], [["Material delay", "Early ordering from own import stock and partners"], ["Bad weather", "Schedule buffer; work-at-height safety rules"], ["Grid approval delay", "Application filed early; documents prepared in advance"], ["Future shading", "Shading analysis and design margin"]])}`);

  const p11 = page("Standards, Quality and FAQ", "International practice", `
    ${h2("Applicable Standards")}${tbl(["Area", "Standard"], [["PV modules: design qualification", "IEC 61215"], ["PV modules: safety", "IEC 61730"], ["Inverters: safety", "IEC 62109-1 / 62109-2"], ["PV system documentation and commissioning", "IEC 62446-1"], ["PV installation wiring and protection", "IEC 60364-7-712"], ["Lightning protection", "IEC 62305"]])}
    <p class="note">Final list is confirmed against product datasheets and the local grid code.</p>
    ${h2("Quality, Safety and Handover", "tl")}<div class="g3">${card("Quality", "Certified, tested equipment", "am")}${card("Health and safety", "Trained crew, safety gear", "tl")}${card("Insurance", "Transit and installation cover", "nv")}</div>
    <p class="note"><b>Handover documents:</b> as-built drawings, test and commissioning reports, datasheets and warranty certificates, O&amp;M manual, monitoring access.</p>
    ${h2("Frequently Asked Questions")}<div class="faq"><p><b>How often should panels be cleaned?</b> Every 2–3 weeks depending on dust.</p><p><b>Can the system be expanded later?</b> Yes, subject to inverter capacity and roof area.</p><p><b>Does it work on cloudy days?</b> Yes, at reduced output${bat ? "; the battery covers backup" : ""}.</p><p><b>Who do I call for service?</b> K&amp;S support: ${PHONE}.</p></div>`);

  const steps = [["Contract and advance", "am"], ["Design approval", "cr"], ["Material delivery", "cr"], ["Structure and panels", "cr"], [hasInv ? "Inverter and wiring" : "Wiring", "cr"], ["Testing and commissioning", "cr"], ["Handover and training", "cr"], [timeline ? `≈ ${timeline.label}` : "≈ 2–3 weeks", "or"]];
  const p12 = page("Timeline, Warranty and<br>Terms", "One year free<br>maintenance", `
    ${h2("Implementation Plan")}<div class="g4 steps">${steps.map(([t, c], i) => `<div class="cd ${c}"><b>${i < 7 ? i + 1 : "⏱"}</b><span>${t}</span></div>`).join("")}</div>
    ${h2("Warranty and Support", "tl")}${tbl(["Component", "Warranty", "Provided by"], warrantyRows)}
    ${h2("Scope of Work", "nv")}<div class="g2">${card("Included", "All listed equipment • Installation and commissioning • Client training and handover documents • 1-year free maintenance", "tl s l")}${card("Excluded", "Roof repair or civil work • Main distribution board upgrade • DISCO fees and taxes not listed • Removal of shading objects", "or s l")}</div>
    ${h2("Key Terms")}<ol class="kt"><li>Valid until ${valid ? formatDate(valid) : "—"}; prices may change after expiry.</li><li>Work starts after the advance payment and signed acceptance.</li><li>Ownership of materials passes to the client on full payment.</li><li>Scope changes are quoted separately and agreed in writing.</li><li>Generation and savings figures are estimates, not guarantees.</li></ol>`);

  const ds = datasheets.map((d, i) => `<section class="pg">${head("Technical Datasheet", esc(d.title) + (i && datasheets[i - 1].title === d.title ? " (cont.)" : ""))}<div class="bd ds"><img src="${d.image}" alt=""></div>${foot()}</section>`).join("");

  const IC = {
    pin: '<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z"/>',
    wa: '<path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.2 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/>',
    mail: '<path d="M3 5h18v14H3z" fill="none" stroke="currentColor" stroke-width="2"/><path d="m3 6 9 7 9-7" fill="none" stroke="currentColor" stroke-width="2"/>',
    web: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    fb: '<path d="M14 8h3V4h-3c-2.8 0-4 1.8-4 4.5V11H7v4h3v7h4v-7h3l1-4h-4V9c0-.6.4-1 1-1z"/>',
    ig: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3"/>',
    yt: '<path d="M22 8.2a3 3 0 0 0-2.1-2.1C18 5.6 12 5.6 12 5.6s-6 0-7.9.5A3 3 0 0 0 2 8.2 31 31 0 0 0 1.6 12 31 31 0 0 0 2 15.8a3 3 0 0 0 2.1 2.1c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.1c.3-1.3.4-2.5.4-3.8s-.1-2.5-.4-3.8zM10 15V9l5.2 3z"/>',
  };
  const ico = (k: keyof typeof IC) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">${IC[k]}</svg>`;
  const L = { map: "https://maps.google.com/?q=Ramzan+Plaza+College+Road+Bhakkar", wa: "https://wa.me/923280454939", tel: "tel:+923280454939", mail: "mailto:info@knssolar.com.pk", web: "https://knssolar.com.pk", fb: "https://www.facebook.com/KSSolarEnergy", ig: "https://www.instagram.com/knssolarenergy", yt: "https://www.youtube.com/@KSSolarEnergy" };
  const ccard = (k: keyof typeof IC, c: string, label: string, href: string, main: string, sub: string) => `<a class="cc" href="${href}" target="_blank" rel="noreferrer"><div class="cch ${c}"><span>${ico(k)}</span>${label}</div><b>${main}</b><p>${sub}</p></a>`;
  const soc = (k: keyof typeof IC, c: string, name: string, h: string, href: string) => `<a class="so" href="${href}" target="_blank" rel="noreferrer"><span class="${c}">${ico(k)}</span><div><b>${name}</b><small>${h}</small></div></a>`;
  const back = `<section class="pg back2">
    <div class="b2top"><img class="clogo" src="${abs("/portfolio/ks-logo-full.png")}" alt="K&amp;S Solar Energy"><i class="vline"></i><img class="crun" src="${abs("/portfolio/run-by-sun.png")}" alt="Run by Sun"><div class="lsc"><em>Let's Stay</em><strong>CONNECTED</strong></div></div>
    <div class="stripe"><i></i><i></i><i></i></div>
    <div class="b2bd">
      <p class="b2lead">Visit us, call us or follow us online — our team is always ready to help you switch to clean, affordable solar energy.</p>
      <div class="g2">${ccard("pin", "or", "HEAD OFFICE", L.map, "K&amp;S Solar Energy", "4-Basement, Ramzan Plaza, College Road, Bhakkar, Punjab, Pakistan")}${ccard("wa", "tl", "CALL / WHATSAPP", L.wa, "+92-328-0454939", "Mon – Sat, 9:00 AM – 6:00 PM • Quick response on WhatsApp")}${ccard("mail", "am", "EMAIL", L.mail, "info@knssolar.com.pk", "Send us your electricity bill for a free savings estimate")}${ccard("web", "nv", "WEBSITE", L.web, "www.knssolar.com.pk", "Projects, products &amp; our latest solar installations")}</div>
      <div class="socw"><h3>FOLLOW US ON SOCIAL MEDIA</h3><div class="g4">${soc("fb", "fbc", "Facebook", "K&amp;S Solar Energy", L.fb)}${soc("ig", "igc", "Instagram", "@knssolarenergy", L.ig)}${soc("wa", "wac", "WhatsApp", "0328-0454939", L.wa)}${soc("yt", "ytc", "YouTube", "K&amp;S Solar Energy", L.yt)}</div></div>
      <a class="find" href="${L.map}" target="_blank" rel="noreferrer"><span class="fpin">${ico("pin")}</span><div><b>Find us in Bhakkar</b><p>Ramzan Plaza, College Road — near the main commercial market.</p><p>Free site survey within Bhakkar city; out-of-city surveys on appointment.</p><u>Open in Google Maps →</u></div></a>
      <div class="b2reg">K&amp;S Solar Energy &nbsp;|&nbsp; SECP Registered &nbsp;|&nbsp; PPIB Registered &nbsp;|&nbsp; PEC Registered &nbsp;|&nbsp; Proposal ${esc(p.proposalNo)}</div>
    </div>
    <div class="b2photo" style="background-image:url('${abs("/portfolio/cover-house.jpg")}')"></div>
    <footer class="ft"><span>${ADDR}</span><span>${PHONE}<br>knssolar.com.pk</span></footer></section>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Proposal ${esc(p.proposalNo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
@page{size:A4;margin:0}
.pg:last-child{page-break-after:auto;break-after:auto}
:root{--nv:#13294B;--am:#F5A623;--or:#C2410C;--tl:#0F766E;--cr:#FFF7E8;--ln:#EEE6D8;--ink:#1F2937;--mu:#6B7280}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Poppins,"Segoe UI",Arial,sans-serif;color:var(--ink);font-size:10.5px;line-height:1.5}
.pg{width:210mm;height:296mm;position:relative;overflow:hidden;page-break-after:always;break-after:page;display:flex;flex-direction:column}
.pg.auto{height:auto;min-height:296mm;overflow:visible}
.hd{background:var(--nv);color:#fff;display:flex;justify-content:space-between;align-items:center;padding:9mm 14mm 7mm}
.hd h1{font-size:22px;font-weight:700;line-height:1.25}.hd span{color:var(--am);font-size:9px;font-weight:600;text-align:right;line-height:1.35}
.stripe{display:flex;height:2.4mm}.stripe i{flex:1;background:var(--am)}.stripe i+i{background:var(--or)}.stripe i+i+i{background:var(--tl)}
.bd{flex:1;padding:8mm 14mm 22mm}
.ft{position:absolute;left:0;right:0;bottom:0;height:13mm;background:var(--nv);color:#E5E7EB;display:flex;justify-content:space-between;align-items:center;padding:0 14mm;font-size:8.5px;text-align:right}
.pg.auto .ft{position:static;margin-top:auto}
.lead{font-size:10.5px;margin-bottom:5mm;color:#374151}
h2{font-size:14px;font-weight:700;margin:6mm 0 2.8mm}h2.or{color:var(--or)}h2.tl{color:var(--tl)}h2.nv{color:var(--nv)}
.g2,.g3,.g4{display:grid;gap:3mm}.g2{grid-template-columns:1fr 1fr}.g3{grid-template-columns:repeat(3,1fr)}.g4{grid-template-columns:repeat(4,1fr)}.g2.top{align-items:start}
.cd{border-radius:2.5mm;padding:3.5mm 4mm;min-height:19mm;display:flex;flex-direction:column;justify-content:center;break-inside:avoid}
.cd b{font-size:16px;font-weight:700;line-height:1.2}.cd span{font-size:8.5px;font-weight:600;margin-top:1mm;line-height:1.35}
.cd.am{background:var(--am);color:var(--nv)}.cd.or{background:var(--or);color:#fff}.cd.tl{background:var(--tl);color:#fff}.cd.nv{background:var(--nv);color:#fff}.cd.cr{background:var(--cr);color:var(--nv)}
.cd.cr.o b{color:var(--or)}.cd.cr.t b{color:var(--tl)}.cd.cr.n b{color:var(--nv)}
.cd.s b{font-size:11px}.cd.l span{font-size:9.5px;font-weight:500;margin-top:2mm}.cd.big b{font-size:22px}.cd.big{min-height:24mm}
.bx{border:1.6px solid var(--am);background:#FFFBF2;border-radius:2.5mm;padding:3.5mm 4mm;break-inside:avoid}.bx b{display:block;font-size:11.5px;color:var(--nv);margin-bottom:1mm}.bx span{font-size:9px;color:#4B5563}
.bx.orb{border-color:var(--or)}.bx.tlb{border-color:var(--tl);background:#fff}.bx.nvb{border-color:var(--nv);background:#fff}
.pills{display:flex;flex-wrap:wrap;gap:2.5mm}.pills span{border:1.6px solid var(--am);background:#FFFBF2;border-radius:20mm;padding:1.6mm 4mm;font-size:9px;font-weight:600;color:var(--nv)}.pills .or{border-color:var(--or)}.pills .tl{border-color:var(--tl)}.pills .nv{border-color:var(--nv);background:#fff}
table{width:100%;border-collapse:collapse;font-size:9.5px}th{background:var(--nv);color:#fff;text-align:left;font-weight:600;padding:2mm 3mm}td{padding:1.8mm 3mm;border-bottom:1px solid var(--ln)}tbody tr:nth-child(even) td{background:#FFFBF2}tr{break-inside:avoid}
table.kv td:first-child{color:var(--mu);width:42%}table.sm td{padding:1.2mm 3mm}
table.qt td:nth-child(n+2),table.qt th:nth-child(n+2){text-align:right;white-space:nowrap}.fx{font-size:8px;color:var(--mu);margin-top:.6mm}
.totbar{margin-top:4mm;background:var(--am);border-radius:2.5mm;display:flex;justify-content:space-between;align-items:center;padding:4mm 6mm;color:var(--nv);font-weight:700;font-size:13px}.totbar b{font-size:20px}
.pay .cd{background:#fff;color:var(--nv);border-top:4px solid var(--am);border-radius:0 0 2mm 2mm;box-shadow:0 0 0 1px var(--ln)}.pay .pb{border-top-color:var(--or)}.pay .pc{border-top-color:var(--tl)}.pay .pd{border-top-color:var(--nv)}.pay .pd b{font-size:11px}
.flow{display:flex;align-items:center;gap:3mm}.flow em{font-style:normal;color:var(--mu);font-size:14px}.fl{flex:1;border-radius:2.5mm;padding:3mm;text-align:center;font-weight:700;font-size:10.5px}.fl small{display:block;font-weight:500;font-size:8.5px}
.fl.am{background:var(--am);color:var(--nv)}.fl.or{background:var(--or);color:#fff}.fl.tl{background:var(--tl);color:#fff}.fl.nv{background:var(--nv);color:#fff}
.note{font-size:8.5px;color:var(--mu);font-style:italic;margin-top:2mm}
.subtot{margin-top:4mm;border:1px solid var(--ln);border-radius:2.5mm;padding:2mm 6mm;font-size:12px;color:var(--nv)}.subtot div{display:flex;justify-content:space-between;padding:1.2mm 0}.subtot .disc b{color:var(--or)}.subtot+.totbar{margin-top:2mm}
.gt.tight{font-size:6.5px}.gt.tight th,.gt.tight td{padding:1mm .3mm}
.gt{font-size:8px}.gt th{padding:1.4mm 1mm;text-align:center}.gt th:first-child{text-align:left}.gt td{padding:1mm;border-bottom:1px solid var(--ln)}.gt td:first-child{white-space:nowrap;width:40mm}.gt i{display:block;height:3mm;border-radius:1mm}.gt i.am{background:var(--am)}.gt i.or{background:var(--or)}.gt i.tl{background:var(--tl)}.gt i.nv{background:var(--nv)}
.steps .cd b{font-size:15px}.steps .cd span{font-size:9px}
.faq p{margin-bottom:1.8mm;font-size:9.5px}.faq b{color:var(--nv)}
ol.kt{padding-left:5mm}ol.kt li{margin-bottom:1.2mm;font-size:9.5px}ol.kt li.red{color:var(--or);font-weight:600}
.sig{display:flex;gap:10mm;margin-top:16mm}.sig div{flex:1;border-top:1.5px solid var(--nv);padding-top:2mm;font-weight:600;color:var(--nv);font-size:9.5px}
.ds{display:flex;justify-content:center;min-height:0;padding-bottom:18mm}.ds img{max-width:100%;max-height:230mm;object-fit:contain}
.cover{background:var(--cr)}
.ctop{background:var(--nv);color:#fff;height:135mm;position:relative;overflow:hidden;padding:14mm 14mm 0}
.sun1{position:absolute;right:-28mm;top:-42mm;width:125mm;height:125mm;border-radius:50%;background:#2B4A7A}.sun2{position:absolute;right:-10mm;top:-25mm;width:90mm;height:90mm;border-radius:50%;background:var(--am)}.sun3{position:absolute;right:5mm;top:-10mm;width:60mm;height:60mm;border-radius:50%;background:#FFD36B}
.brand{font-size:10px;font-weight:700;letter-spacing:.18em;position:relative}.run{color:var(--am);font-size:9px;position:relative}
.ttl{position:absolute;left:14mm;bottom:16mm;right:60mm}.ttl small{color:var(--am);font-weight:700;letter-spacing:.2em;font-size:9px}.ttl h1{font-size:38px;font-weight:700;line-height:1.12;margin:2mm 0 4mm}.ttl p{font-size:12px;color:#D1D5DB}
.cbar{height:34mm;display:flex;align-items:center;gap:4mm;padding:0 10mm;background:#fff}.clogo{height:20mm}.vline{width:1.5px;height:18mm;background:var(--nv)}.crun{height:7mm}
.badges{margin-left:auto;display:flex;gap:3mm;background:var(--nv);border-radius:3mm;padding:2.5mm 3.5mm}.badges div{text-align:center}.badges small{display:block;color:#fff;font-size:7px;font-weight:600;line-height:1.25;margin-top:1mm}
.shield{display:flex;align-items:center;justify-content:center;width:15mm;height:15mm;background:#fff;border-radius:2mm 2mm 7mm 7mm;border-bottom:2px solid var(--am)}.shield img{max-width:12mm;max-height:12mm}
.cphoto{height:122mm;background-size:cover;background-position:center 40%;position:relative}.cshade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(19,41,75,0) 35%,rgba(19,41,75,.92) 88%)}
.photo-caption{position:absolute;top:3mm;left:4mm;padding:1mm 2mm;background:var(--nv);color:var(--cr);font-size:7px;border-radius:1mm}
.project-gallery{display:grid;gap:5mm}.project-photo{break-inside:avoid;border-bottom:1px solid var(--ln);padding-bottom:3mm}.project-images{display:grid;grid-template-columns:1fr 1fr;gap:2mm}.project-images img{display:block;width:100%;height:40mm;object-fit:cover;border-radius:2mm}.project-info{display:flex;align-items:center;gap:3mm;padding-top:2mm}.project-index{color:var(--or);font-size:18px;font-weight:700}.project-info h2{margin:0;color:var(--nv);font-size:12px}.project-info p{font-size:9px;color:var(--mu)}.project-info>b{margin-left:auto;color:var(--tl);font-size:11px;white-space:nowrap}
.cover .ttl{position:absolute;left:12mm;right:12mm;bottom:9mm;color:#fff}.cover .ttl h1{font-size:32px;margin:1.5mm 0 2mm}.cover .ttl p{font-size:10.5px;color:#E5E7EB}
.back2{background:#fff}.b2top{height:36mm;display:flex;align-items:center;gap:4mm;padding:0 10mm}.lsc{margin-left:auto;text-align:right;color:var(--nv);line-height:1}.lsc em{display:block;font-size:22px;font-weight:600;color:var(--or)}.lsc strong{font-size:30px;font-weight:800;letter-spacing:.02em}
.b2bd{padding:9mm 12mm 0}.b2lead{text-align:center;font-size:12px;font-weight:500;color:var(--nv);margin:0 10mm 6mm}
a.cc{display:block;text-decoration:none;color:var(--ink);border:1px solid var(--ln);background:#FFFBF2;border-radius:3mm;padding:0 0 3.5mm;overflow:hidden}.cch{display:flex;align-items:center;gap:2.5mm;font-size:10px;font-weight:700;letter-spacing:.06em;color:#fff;padding:2mm 4mm;margin-bottom:2.5mm}.cch span{display:flex}.cch.or{background:var(--or)}.cch.tl{background:var(--tl)}.cch.am{background:var(--am);color:var(--nv)}.cch.nv{background:var(--nv)}
a.cc b{display:block;padding:0 4mm;font-size:14px;color:var(--nv)}a.cc p{padding:1.5mm 4mm 1mm;font-size:9.5px;color:#4B5563}
.socw{margin-top:8mm;background:var(--cr);border-radius:3mm;padding:4mm}.socw h3{font-size:12px;color:var(--nv);margin-bottom:3mm;font-weight:800}
a.so{display:flex;align-items:center;gap:2.5mm;background:#fff;border-radius:20mm;padding:2mm 3mm;text-decoration:none;color:var(--nv)}a.so span{display:flex;align-items:center;justify-content:center;width:9mm;height:9mm;border-radius:50%;color:#fff;flex:none}a.so b{display:block;font-size:10px}a.so small{font-size:8px;color:var(--mu)}
.fbc{background:#1877F2}.igc{background:linear-gradient(45deg,#F58529,#DD2A7B,#8134AF)}.wac{background:#25D366}.ytc{background:#FF0000}
a.find{display:flex;gap:5mm;align-items:center;margin-top:8mm;background:var(--nv);color:#fff;border-radius:3mm;padding:5mm 6mm;text-decoration:none}.fpin{display:flex;align-items:center;justify-content:center;width:14mm;height:14mm;border-radius:50%;background:var(--am);color:var(--nv);flex:none}.fpin svg{width:8mm;height:8mm}a.find b{font-size:15px}a.find p{font-size:9.5px;color:#D1D5DB}a.find u{font-size:9.5px;color:var(--am);font-weight:600}
.b2reg{text-align:center;font-size:8.5px;color:var(--mu);margin-top:5mm}
.b2photo{position:absolute;left:0;right:0;bottom:13mm;height:62mm;background-size:cover;background-position:center 70%;-webkit-mask-image:linear-gradient(180deg,transparent,#000 45%);mask-image:linear-gradient(180deg,transparent,#000 45%)}
.cfields{display:grid;grid-template-columns:1fr 1fr;gap:9mm 10mm;padding:14mm}.cfields small{display:block;font-size:8px;font-weight:700;letter-spacing:.14em}.cfields small.o{color:var(--or)}.cfields small.t{color:var(--tl)}.cfields small.n{color:var(--nv)}.cfields b{font-size:12.5px;color:var(--nv);overflow-wrap:anywhere}.cfields a{color:var(--nv);text-decoration:none}
@media screen{body{background:#E5E7EB}.pg{margin:6mm auto;box-shadow:0 2px 12px rgba(0,0,0,.15);background:#fff}.pg.cover{background:var(--cr)}}
</style></head><body>${cover}${p2}${projectGallery}${p3}${p4}${p5}${p6}${p7}${p8}${p9}${p10}${p11}${p12}${ds}${back}</body></html>`;
}
