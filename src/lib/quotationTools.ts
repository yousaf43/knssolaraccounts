// Sample quotations (reusable templates), WhatsApp sharing and Excel export for quotations.
import JSZip from "jszip";
import type { InvoiceItem } from "@/data/mockData";

export type QuotationSample = {
  id: string;
  name: string;
  projectName: string;
  systemCapacityKw?: number;
  items: InvoiceItem[];
  notes: string;
  tax: number;
  discount: number;
};

export type QuotationDoc = {
  number: string;
  customer: string;
  date: string;
  dueDate: string;
  projectName?: string;
  systemCapacityKw?: number;
  salesExecutivePhone?: string;
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
  discount?: number;
};

/** Blank or invalid capacity is omitted rather than guessed from products. */
export function quotationCapacity(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

type SampleSource = Pick<QuotationDoc, "projectName" | "systemCapacityKw" | "items" | "notes" | "tax" | "discount">;

/** A sample keeps the items and pricing only; customer, number and dates belong to each new quotation. */
export function sampleFromQuotation(name: string, source: SampleSource, id: string = crypto.randomUUID()): QuotationSample {
  return {
    id,
    name: name.trim(),
    projectName: source.projectName || "",
    systemCapacityKw: quotationCapacity(source.systemCapacityKw),
    items: (source.items || []).filter((i) => (i.description || "").trim()).map((i) => ({ ...i })),
    notes: source.notes || "",
    tax: Number(source.tax) || 0,
    discount: Number(source.discount) || 0,
  };
}

/** Form values a new quotation starts with when a sample is used. */
export function sampleSeed(sample: QuotationSample) {
  return {
    projectName: sample.projectName,
    systemCapacityKw: quotationCapacity(sample.systemCapacityKw),
    items: sample.items.map((i) => ({ ...i })),
    notes: sample.notes,
    tax: sample.tax,
    discount: sample.discount,
  };
}

export function quotationTotals(doc: Pick<QuotationDoc, "items" | "tax" | "discount">) {
  const subtotal = (doc.items || []).reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const discount = Math.min(subtotal, Math.max(0, Number(doc.discount) || 0));
  const taxRate = Number(doc.tax) || 0;
  const taxAmount = (subtotal - discount) * (taxRate / 100);
  return { subtotal, discount, taxRate, taxAmount, total: subtotal - discount + taxAmount };
}

/** Pakistani numbers to WhatsApp's international form (03001234567 -> 923001234567); "" when unusable. */
export function whatsappNumber(phone?: string | null): string {
  let d = (phone || "").split(/[,/;]/)[0].replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "92" + d.slice(1);
  else if (d.length === 10 && d.startsWith("3")) d = "92" + d;
  return d.length >= 11 && d.length <= 15 ? d : "";
}

type Format = { money: (n: number) => string; date: (d: string) => string };
type Company = { name?: string; phone?: string };

export function quotationWhatsAppText(doc: QuotationDoc, company: Company, f: Format): string {
  const t = quotationTotals(doc);
  const lines: string[] = [];
  if (company.name) lines.push(`*${company.name}*`);
  lines.push(`*Quotation ${doc.number}*`);
  lines.push(`Date: ${f.date(doc.date)}${doc.dueDate ? ` | Valid until: ${f.date(doc.dueDate)}` : ""}`);
  if (doc.customer) lines.push(`Customer: ${doc.customer}`);
  if (doc.projectName) lines.push(`Project: ${doc.projectName}`);
  if (quotationCapacity(doc.systemCapacityKw)) lines.push(`System Capacity: ${doc.systemCapacityKw} kW`);
  if (doc.salesExecutivePhone?.trim()) lines.push(`Sales Executive Contact: ${doc.salesExecutivePhone.trim()}`);
  lines.push("");
  doc.items.forEach((i, n) => {
    lines.push(`${n + 1}. ${i.bundleTitle || i.description}`);
    lines.push(`   ${i.qty} x ${f.money(i.rate)} = ${f.money(i.amount)}`);
  });
  lines.push("");
  if (t.discount > 0 || t.taxAmount > 0) lines.push(`Subtotal: ${f.money(t.subtotal)}`);
  if (t.discount > 0) lines.push(`Discount: -${f.money(t.discount)}`);
  if (t.taxAmount > 0) lines.push(`Tax (${t.taxRate}%): ${f.money(t.taxAmount)}`);
  lines.push(`*Total: ${f.money(t.total)}*`);
  if (doc.notes?.trim()) lines.push("", doc.notes.trim());
  if (company.phone) lines.push("", `Contact: ${company.phone}`);
  return lines.join("\n");
}

/** Opens the customer's chat when their number is usable, otherwise WhatsApp's contact picker. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  const n = whatsappNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

export type SheetCell = string | number | null;
export type SheetRow = { cells: SheetCell[]; bold?: boolean };

export function quotationSheetRows(doc: QuotationDoc, company: Company, f: Pick<Format, "date">): SheetRow[] {
  const t = quotationTotals(doc);
  const rows: SheetRow[] = [
    { cells: [company.name || "Quotation"], bold: true },
    { cells: ["Quotation #", doc.number] },
    { cells: ["Date", f.date(doc.date)] },
    { cells: ["Valid until", doc.dueDate ? f.date(doc.dueDate) : ""] },
    { cells: ["Customer", doc.customer] },
  ];
  if (doc.projectName) rows.push({ cells: ["Project", doc.projectName] });
  if (quotationCapacity(doc.systemCapacityKw)) rows.push({ cells: ["System Capacity (kW)", doc.systemCapacityKw!] });
  if (doc.salesExecutivePhone?.trim()) rows.push({ cells: ["Sales Executive Contact", doc.salesExecutivePhone.trim()] });
  rows.push({ cells: [] });
  rows.push({ cells: ["#", "Description", "Qty", "Rate", "Amount"], bold: true });
  doc.items.forEach((i, n) => rows.push({ cells: [n + 1, i.bundleTitle || i.description, Number(i.qty) || 0, Number(i.rate) || 0, Number(i.amount) || 0] }));
  rows.push({ cells: [] });
  rows.push({ cells: [null, null, null, "Subtotal", t.subtotal] });
  if (t.discount > 0) rows.push({ cells: [null, null, null, "Discount", -t.discount] });
  if (t.taxAmount > 0) rows.push({ cells: [null, null, null, `Tax (${t.taxRate}%)`, t.taxAmount] });
  rows.push({ cells: [null, null, null, "Total", t.total], bold: true });
  if (doc.notes?.trim()) rows.push({ cells: [] }, { cells: ["Notes", doc.notes.trim()] });
  return rows;
}

const xmlEsc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const colName = (i: number) => String.fromCharCode(65 + i);

export function sheetXml(rows: SheetRow[], widths: number[]): string {
  const body = rows.map((row, r) => {
    const cells = row.cells.map((v, c) => {
      if (v === null || v === undefined || v === "") return "";
      const ref = `${colName(c)}${r + 1}`;
      const style = row.bold ? ' s="1"' : "";
      return typeof v === "number"
        ? `<c r="${ref}"${style}><v>${v}</v></c>`
        : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

/** A real .xlsx workbook (one sheet) that Excel and Google Sheets open without a format warning. */
export function xlsxZip(rows: SheetRow[], widths: number[], sheetName = "Quotation"): JSZip {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`);
  zip.file("xl/worksheets/sheet1.xml", sheetXml(rows, widths));
  return zip;
}

export function buildXlsx(rows: SheetRow[], widths: number[], sheetName = "Quotation"): Promise<Blob> {
  return xlsxZip(rows, widths, sheetName).generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export async function downloadQuotationExcel(doc: QuotationDoc, company: Company, f: Pick<Format, "date">) {
  const blob = await buildXlsx(quotationSheetRows(doc, company, f), [14, 60, 10, 16, 18]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Quotation-${(doc.number || "sample").replace(/[^\w-]+/g, "_")}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function shareQuotationOnWhatsApp(doc: QuotationDoc, phone: string | null | undefined, settings: { companyName?: string; companyPhone?: string }, f: Format) {
  const text = quotationWhatsAppText(doc, { name: settings.companyName, phone: settings.companyPhone }, f);
  window.open(whatsappLink(phone, text), "_blank", "noopener,noreferrer");
}
