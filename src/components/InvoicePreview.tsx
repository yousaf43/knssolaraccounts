import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Printer, X, MessageCircle, FileSpreadsheet } from "lucide-react";
import { downloadQuotationExcel, shareQuotationOnWhatsApp } from "@/lib/quotationTools";
import type { Invoice, Receipt } from "@/data/mockData";
import { useSettings } from "@/contexts/SettingsContext";
import { getInvoicePaymentSummary } from "@/utils/invoicePayments";
import ksLogo from "@/assets/ks-logo.png";

type Props = {
  invoice: Invoice;
  onClose: () => void;
  receipts?: Receipt[];
  customerOutstanding?: number;
  customerPhone?: string;
  customerAddress?: string;
  docType?: "invoice" | "quotation";
};

// Convert number to words (for PKR amounts)
function numberToWords(num: number): string {
  if (num === 0) return "Zero";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function convertHundreds(n: number): string {
    if (n === 0) return "";
    if (n < 20) return ones[n] + " ";
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? " " + ones[n % 10] : "") + " ";
    return ones[Math.floor(n / 100)] + " Hundred " + convertHundreds(n % 100);
  }

  function convert(n: number): string {
    if (n === 0) return "";
    if (n < 100) return convertHundreds(n);
    if (n < 1000) return convertHundreds(n);
    if (n < 100000) return ones[Math.floor(n / 1000)] || convertHundreds(Math.floor(n / 1000)) + "Thousand " + convertHundreds(n % 1000);
    if (n < 10000000) {
      const lacs = Math.floor(n / 100000);
      const rem = n % 100000;
      return convertHundreds(lacs) + "Lac " + (rem > 0 ? convert(rem) : "");
    }
    const crores = Math.floor(n / 10000000);
    const rem = n % 10000000;
    return convertHundreds(crores) + "Crore " + (rem > 0 ? convert(rem) : "");
  }

  const intPart = Math.floor(num);
  const decPart = Math.round((num - intPart) * 100);
  let result = convert(intPart).trim();
  if (decPart > 0) result += " and " + convert(decPart).trim() + " Paisa";
  return result + " Only";
}

export function InvoicePreview({ invoice, onClose, receipts = [], customerOutstanding = 0, customerPhone, customerAddress, docType = "invoice" }: Props) {
  const isQuotation = docType === "quotation";
  const docLabel = isQuotation ? "Quotation" : "Invoice";
  const { formatCurrency, settings, formatDate } = useSettings();
  const printRef = useRef<HTMLDivElement>(null);
  const [printWidth, setPrintWidth] = useState<"a4" | "80mm" | "58mm">("a4");

  const subtotal = invoice.items.reduce((s, i) => s + i.amount, 0);
  const discountRate = invoice.discount ?? 0;
  const discountAmount = discountRate; // flat amount
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxRate = invoice.tax ?? 0;
  const taxAmount = afterDiscount * (taxRate / 100);
  const total = afterDiscount + taxAmount;

  // Calculate paid and balance
  const { totalPaid } = getInvoicePaymentSummary(invoice, receipts);
  const invoiceBalance = total - totalPaid;

  // Account balance = customer's total outstanding (passed in, or fallback to invoice balance)
  const accountBalance = customerOutstanding !== undefined ? customerOutstanding : invoiceBalance;

  const amountInWords = numberToWords(Math.round(accountBalance));

  const termsList = (settings.invoiceTerms ?? "").split("\n").map((t) => t.trim()).filter(Boolean);

  const handlePrint = async () => {
    const content = printRef.current;
    if (!content) return;
    const thermal = printWidth !== "a4";
    const width = printWidth === "58mm" ? "58mm" : "80mm";
    const printCss = thermal ? `@page { size: ${width} auto; margin: 0; } body { width: ${width}; padding: 3mm; font-size: 10px; } .header { display: block; text-align: center; margin-bottom: 10px; padding-bottom: 8px; } .header > div:first-child { margin-bottom: 6px; } .company-right h2 { font-size: 14px; } .company-right p { font-size: 9px; } .logo { max-height: 42px; max-width: 100%; } .invoice-title { font-size: 16px; margin: 10px 0; } .customer-info { display: block; margin-bottom: 10px; } .customer-info .right { text-align: left; margin-top: 6px; } .customer-info .right div { justify-content: space-between; gap: 4px; } table { margin: 8px 0; } th, td { padding: 4px 3px; font-size: 9px; } .totals-section { display: block; } .notes-box { padding-right: 0; margin-bottom: 8px; } .totals-box { width: 100%; } .terms-section { margin-top: 12px; padding-top: 8px; } .terms-section ol { font-size: 8px; } .footer-bar { height: 5px; margin-top: 10px; }` : "@page { size: A4 portrait; margin: 12mm; }";
    const win = window.open("", "_blank");
    if (!win) return;
    const printable = content.cloneNode(true) as HTMLDivElement;
    const sourceImages = Array.from(content.querySelectorAll("img"));
    printable.querySelectorAll("img").forEach((image, index) => {
      const source = sourceImages[index];
      image.src = source.src;
      if (!source.complete || !source.naturalWidth) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = source.naturalWidth;
        canvas.height = source.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(source, 0, 0);
        image.src = canvas.toDataURL("image/png");
      } catch { /* Private cross-origin logos retain their signed URL. */ }
    });
    win.document.write(`
      <html><head><base href="${window.location.origin}/"><title>${docLabel} ${invoice.number}</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: Arial, sans-serif; padding: 30px; color: #111; font-size: 13px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #1e3a8a; }
        .company-right { text-align: center; }
        .company-right h2 { font-size: 18px; font-weight: bold; color: #1e3a8a; text-align: center; }
        .company-right p { font-size: 11px; color: #444; margin-top: 2px; text-align: center; }
        .invoice-title { text-align: center; font-size: 22px; font-weight: bold; margin: 16px 0; text-decoration: underline; }
        .customer-info { display: flex; justify-content: space-between; margin-bottom: 16px; }
        .customer-info .left p { font-weight: bold; font-size: 13px; }
        .customer-info .left span { font-size: 11px; color: #555; }
        .customer-info .right { text-align: right; font-size: 12px; }
        .customer-info .right div { display: flex; justify-content: flex-end; gap: 16px; margin-bottom: 2px; }
        table { width: 100%; border-collapse: collapse; margin: 12px 0; }
        th { background: #1e3a8a; color: #fff; padding: 7px 10px; text-align: left; font-size: 12px; }
        th.text-right { text-align: right; }
        th.text-center { text-align: center; }
        td { padding: 6px 10px; border-bottom: 1px solid #e5e7eb; font-size: 12px; }
        td.text-right { text-align: right; }
        td.text-center { text-align: center; }
        .totals-section { display: flex; justify-content: space-between; margin-top: 12px; }
        .notes-box { font-size: 11px; color: #555; flex: 1; padding-right: 20px; }
        .totals-box { width: 260px; border: 1px solid #ddd; padding: 10px; }
        .totals-box .total-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
        .totals-box .grand-total { display: flex; justify-content: space-between; padding: 6px 0; font-size: 15px; font-weight: bold; border-top: 2px solid #1e3a8a; margin-top: 4px; color: #1e3a8a; }
        .totals-box .balance-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 12px; color: #444; border-top: 1px solid #ddd; margin-top: 4px; }
        .words-line { font-size: 11px; margin-top: 10px; font-style: italic; }
        .words-line strong { font-style: normal; }
        .words-line { font-size: 11px; margin-top: 10px; font-style: italic; }
        .words-line strong { font-style: normal; }
        .terms-section { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; }
        .terms-section { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; }
        .terms-section p { font-size: 11px; font-weight: bold; color: #333; margin-bottom: 8px; }
        .terms-section ol { font-size: 9px; color: #666; padding-left: 16px; line-height: 1.6; }
        .terms-section li { margin-bottom: 2px; }
        .footer-bar { background: #1e3a8a; height: 12px; margin-top: 24px; border-radius: 2px; }
        .quotation-header .company-right { flex: 0 1 75%; text-align: right; }
        .quotation-header .company-right h2, .quotation-header .company-right p { text-align: right; }
        .logo { max-height: 60px; max-width: 120px; object-fit: contain; }
        img { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
        th { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .footer-bar { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        ${printCss}
      </style></head><body>
      ${printable.innerHTML}
      </body></html>
    `);
    win.document.close();
    await Promise.all(Array.from(win.document.images).map((image) => image.decode().catch(() => {})));
    win.print();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">{docLabel} Preview</h2>
        <div className="flex flex-wrap justify-end gap-2">
          <select aria-label="Print size" value={printWidth} onChange={(event) => setPrintWidth(event.target.value as "a4" | "80mm" | "58mm")} className="h-9 rounded-md border border-input bg-background px-2 text-xs">
            <option value="a4">A4</option>
            <option value="80mm">Thermal 80mm</option>
            <option value="58mm">Thermal 58mm</option>
          </select>
          {isQuotation && (
            <>
              <Button variant="outline" size="sm" className="border-success/50 text-success hover:bg-success/10 hover:text-success" onClick={() => shareQuotationOnWhatsApp(invoice, customerPhone, settings, { money: formatCurrency, date: formatDate })}>
                <MessageCircle className="w-4 h-4 mr-1" /> Share on WhatsApp
              </Button>
              <Button variant="outline" size="sm" onClick={() => void downloadQuotationExcel(invoice, { name: settings.companyName, phone: settings.companyPhone }, { date: formatDate })}>
                <FileSpreadsheet className="w-4 h-4 mr-1" /> Excel
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={handlePrint}>
            <Printer className="w-4 h-4 mr-1" /> Print
          </Button>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="w-5 h-5" />
          </Button>
        </div>
      </div>

      {/* Invoice Preview Card */}
      <div ref={printRef} className="bg-white text-gray-900 border rounded-lg p-8 max-w-3xl mx-auto shadow-sm">
        {/* Header */}
        <div className={`header ${isQuotation ? "quotation-header" : ""} flex justify-between items-start gap-4 mb-6 pb-4 border-b-2 border-blue-900`}>
          <div>
            <img src={settings.logoUrl || ksLogo} alt={`${settings.companyName || "Company"} logo`} className="logo h-14 max-w-[120px] object-contain" />
          </div>
          <div className={`company-right ${isQuotation ? "max-w-[75%] text-right" : "flex-1 text-center"}`}>
            <h2 className="text-xl font-bold text-blue-900">{settings.companyName || "K & S Solar Energy Pvt. Ltd"}</h2>
            <p className="text-xs text-gray-500 mt-1">{settings.companyAddress}</p>
            {settings.companyPhone && <p className="text-xs text-gray-500"><strong>Phone :</strong> {settings.companyPhone}</p>}
            {settings.companyEmail && <p className="text-xs text-gray-500"><strong>Email :</strong> {settings.companyEmail}</p>}
          </div>
        </div>

        {/* Title */}
        <div className="invoice-title text-center text-2xl font-bold underline my-4 text-gray-900">{docLabel}</div>

        {/* Customer + Meta Info */}
        <div className="customer-info flex justify-between mb-4">
          <div className="left">
            <p className="font-bold text-sm">{invoice.customer}</p>
            {customerPhone && <p className="text-xs text-gray-500"><strong>Phone:</strong> {customerPhone}</p>}
            {customerAddress && <p className="text-xs text-gray-500">{customerAddress}</p>}
            {invoice.projectName && <p className="text-xs text-gray-500">Project: {invoice.projectName}</p>}
            {isQuotation && Number(invoice.systemCapacityKw) > 0 && <p className="text-xs text-gray-500"><strong>System Capacity:</strong> {invoice.systemCapacityKw} kW</p>}
            {isQuotation && invoice.salesExecutivePhone && <p className="text-xs text-gray-500"><strong>Sales Executive Contact:</strong> {invoice.salesExecutivePhone}</p>}
          </div>
          <div className="right text-right text-sm space-y-0.5">
            <div className="flex justify-end gap-4"><span className="text-gray-500">Date</span><span className="font-medium">{formatDate(invoice.date)}</span></div>
            <div className="flex justify-end gap-4"><span className="text-gray-500">{isQuotation ? "Valid Until" : "Due Date"}</span><span className="font-medium">{formatDate(invoice.dueDate)}</span></div>
            {invoice.documentNumber && <div className="flex justify-end gap-4"><span className="text-gray-500">Doc No.</span><span className="font-medium">{invoice.documentNumber}</span></div>}
            <div className="flex justify-end gap-4"><span className="text-gray-500">{docLabel} #</span><span className="font-medium">{invoice.number}</span></div>
          </div>
        </div>

        {/* Items Table */}
        <table className="w-full text-sm mb-4 border-collapse">
          <thead>
            <tr>
              <th className="bg-blue-900 text-white px-3 py-2 text-left w-8">Sr.</th>
              <th className="bg-blue-900 text-white px-3 py-2 text-left">Details</th>
              <th className="bg-blue-900 text-white px-3 py-2 text-center w-16">Unit</th>
              <th className="bg-blue-900 text-white px-3 py-2 text-right w-20">Quantity</th>
              <th className="bg-blue-900 text-white px-3 py-2 text-right w-24">UM Rate</th>
              {invoice.items.some(it => (it.discount || 0) > 0) && (
                <th className="bg-blue-900 text-white px-3 py-2 text-right w-16">Disc%</th>
              )}
              <th className="bg-blue-900 text-white px-3 py-2 text-right w-28">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, i) => (
              <tr key={i} className="border-b border-gray-200">
                <td className="px-3 py-2 text-center text-gray-600">{i + 1}</td>
                <td className="px-3 py-2 whitespace-pre-line">{item.description}</td>
                <td className="px-3 py-2 text-center text-gray-600">UNIT</td>
                <td className="px-3 py-2 text-right">{item.qty}</td>
                <td className="px-3 py-2 text-right">{item.rate.toLocaleString()}</td>
                {invoice.items.some(it => (it.discount || 0) > 0) && (
                  <td className="px-3 py-2 text-right text-green-600">{(item.discount || 0) > 0 ? `${item.discount}%` : "—"}</td>
                )}
                <td className="px-3 py-2 text-right font-medium">{formatCurrency(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals + Notes */}
        <div className="totals-section flex justify-between mt-4 gap-6">
          {/* Notes */}
          <div className="notes-box flex-1">
            {invoice.notes && (
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-1">Notes</p>
                <p className="text-xs text-gray-600">{invoice.notes}</p>
              </div>
            )}
          </div>

          {/* Totals Box */}
          <div className="totals-box w-64 border border-gray-300 rounded p-3 text-sm">
            {(taxRate > 0 || discountRate > 0) && (
              <>
                <div className="total-row flex justify-between py-1">
                  <span className="text-gray-600">Subtotal</span>
                  <span className="font-medium">{formatCurrency(subtotal)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="total-row flex justify-between py-1">
                    <span className="text-green-600">Discount</span>
                    <span className="font-medium text-green-600">-{formatCurrency(discountAmount)}</span>
                  </div>
                )}
                {taxRate > 0 && (
                  <div className="total-row flex justify-between py-1">
                    <span className="text-gray-600">{settings.taxLabel || "Tax"} ({taxRate}%)</span>
                    <span className="font-medium">{formatCurrency(taxAmount)}</span>
                  </div>
                )}
              </>
            )}
            <div className="grand-total flex justify-between py-2 border-t-2 border-blue-900 mt-1 text-base font-bold text-blue-900">
              <span>Total:</span>
              <span>{formatCurrency(total)}</span>
            </div>
            {!isQuotation && (
              <>
                <div className="balance-row flex justify-between py-1 border-t border-gray-200 mt-1 text-xs text-gray-600">
                  <span>Paid Amount:</span>
                  <span>{formatCurrency(totalPaid)}</span>
                </div>
                <div className="balance-row flex justify-between py-1 text-xs text-gray-600">
                  <span>Invoice Balance:</span>
                  <span>{formatCurrency(invoiceBalance)}</span>
                </div>
                <div className="balance-row flex justify-between py-1 text-xs font-semibold text-gray-800">
                  <span>Account Balance:</span>
                  <span>{formatCurrency(accountBalance)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Amount in Words */}
        <div className="words-line mt-4 text-xs italic text-gray-700">
          <strong>{isQuotation ? "Total in Words" : "A/C Balance in Words"}</strong> {isQuotation ? numberToWords(Math.round(total)) : amountInWords}.
        </div>

        {/* Terms */}
        {termsList.length > 0 && (
          <div className="terms-section mt-6 pt-4 border-t border-gray-200">
            <p className="text-xs font-bold text-gray-700 mb-2">Terms &amp; Conditions:</p>
            <ol className="text-[10px] text-gray-500 space-y-1 list-decimal list-inside leading-relaxed">
              {termsList.map((t, i) => <li key={i}>{t}</li>)}
            </ol>
          </div>
        )}


        {/* Footer bar */}
        <div className="footer-bar mt-6 h-3 rounded bg-blue-900"></div>
      </div>
    </div>
  );
}
