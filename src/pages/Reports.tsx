import { useState, useMemo, useCallback, useRef, useEffect, Fragment } from "react";
import { BankReconciliationReport } from "@/components/reports/BankReconciliationReport";
import { CustomerSalesDetail } from "@/components/reports/CustomerSalesDetail";
import { CNICSalesReport } from "@/components/reports/CNICSalesReport";
import { GoogleSheetSync } from "@/components/reports/GoogleSheetSync";
import { useCustomerSalesDetailData } from "@/hooks/useCustomerSalesDetailData";
import { useSortableTables } from "@/hooks/useSortableTables";
import { Star, ArrowLeft, Download, FileText, CalendarIcon, Filter, ChevronDown, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import { type Invoice, type Expense, type InventoryItem, type Bill, type Customer, type Receipt, type SalesOrder, type PurchaseOrder, type PurchasePayment, type StockAdjustment } from "@/data/mockData";
import { type CompanyAsset } from "@/pages/Assets";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  LineChart, Line, PieChart, Pie, Cell, LabelList,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { tokenize, matchesTokens, createCustomerSearch } from "@/lib/search";
import { HighlightText } from "@/components/HighlightText";
import { useSettings } from "@/contexts/SettingsContext";
import {
  useInvoicesCloud, useExpensesCloud, useBillsCloud, useInventoryCloud,
  useCustomersCloud, useReceiptsCloud, useSalesOrdersCloud, usePurchaseOrdersCloud,
  useAccountsCloud, useLedgerEntriesCloud, usePurchasePaymentsCloud,
  useStockAdjustmentsCloud, useSolarWashingCloud,
} from "@/hooks/useAppData";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getInvoicePaymentSummary } from "@/utils/invoicePayments";
import { buildDiscountExpenses } from "@/lib/salesDiscounts";
import { countsAsSale } from "@/lib/salesStatus";
import { buildFifoLayers, fifoConsumeCost, fifoRemainingAvgCost, layersForItem, type FifoLayers, type FifoLayer } from "@/lib/fifoCost";
import { buildStockValuation, stockProductKey } from "@/lib/stockValuation";
import { saleAmount, oldBalanceAmount } from "@/lib/oldBalance";
import { amountToWords, formatCompactAmount } from "@/lib/amountWords";
import { toast } from "sonner";

const normName = (v?: string | null) => (v ?? "").trim().toLowerCase();

const uniqueInvoicesById = (items: Invoice[]) =>
  Array.from(new Map(items.map(item => [item.id, item])).values());

type Account = { id: string; name: string; accountTitle: string; code: string; reconcileDate: string; currency: string; fxBalance: number; balance: number };
type LedgerEntry = { id: string; date: string; bank: string; type: "incoming" | "outgoing"; amount: number; description: string; reference: string };

type Report = {
  code: string;
  title: string;
  category: string;
  section: "general" | "analytical";
};

const allReports: Report[] = [
  // General Reports - Sales
  { code: "028", title: "Sale Invoices/Credits (By Date)", category: "Sales", section: "general" },
  { code: "029", title: "Sale Invoices/Credits (By Customer)", category: "Sales", section: "general" },
  { code: "030", title: "Customer Wise Sales Detail", category: "Sales", section: "general" },
  { code: "034", title: "Customer Statement", category: "Sales", section: "general" },
  { code: "037", title: "Unpaid Sale Invoices/Credits (By Customer)", category: "Sales", section: "general" },
  { code: "038", title: "Discount Report (By Customer)", category: "Sales", section: "general" },
  { code: "084", title: "Product Sale Detail (By Date)", category: "Sales", section: "general" },
  { code: "085", title: "Product Sale Detail (By Product)", category: "Sales", section: "general" },
  { code: "088", title: "Product Sale Summary", category: "Sales", section: "general" },
  { code: "235", title: "Category Sale Summary", category: "Sales", section: "general" },
  { code: "236", title: "Product Sale Detail (By Category)", category: "Sales", section: "general" },
  // General Reports - Purchases
  { code: "040", title: "Purchase Invoices (By Date)", category: "Purchases", section: "general" },
  { code: "041", title: "Purchase Invoices (By Supplier)", category: "Purchases", section: "general" },
  { code: "042", title: "Supplier Statement", category: "Purchases", section: "general" },
  { code: "043", title: "Unpaid Purchase Invoices (By Supplier)", category: "Purchases", section: "general" },
  { code: "090", title: "Product Purchase Detail (By Date)", category: "Purchases", section: "general" },
  { code: "091", title: "Product Purchase Summary", category: "Purchases", section: "general" },
  // General Reports - Combined Statements
  { code: "050", title: "Trial Balance", category: "Combined Statements", section: "general" },
  { code: "051", title: "General Ledger", category: "Combined Statements", section: "general" },
  { code: "052", title: "Day Book", category: "Combined Statements", section: "general" },
  // General Reports - Cash & Bank
  { code: "060", title: "Cash Book", category: "Cash & Bank", section: "general" },
  { code: "061", title: "Bank Book", category: "Cash & Bank", section: "general" },
  { code: "062", title: "Bank Reconciliation", category: "Cash & Bank", section: "general" },
  { code: "063", title: "Payment Receipts Summary", category: "Cash & Bank", section: "general" },
  // General Reports - Inventory
  { code: "078", title: "Products List", category: "Inventory", section: "general" },
  { code: "080", title: "Stock Quantity", category: "Inventory", section: "general" },
  { code: "082", title: "Out of Stock", category: "Inventory", section: "general" },
  { code: "083", title: "Low Stock", category: "Inventory", section: "general" },
  { code: "148", title: "Stock Valuation", category: "Inventory", section: "general" },
  { code: "149", title: "Stock Valuation (Avg vs Inventory Cost)", category: "Inventory", section: "general" },
  { code: "173", title: "Opening Stock", category: "Inventory", section: "general" },
  { code: "180", title: "Stock Adjustment Detail (By Date)", category: "Inventory", section: "general" },
  { code: "366", title: "Inventory Transactions Summary By Product", category: "Inventory", section: "general" },
  // General Reports - Taxation
  { code: "100", title: "Sales Tax Report", category: "Taxation", section: "general" },
  { code: "101", title: "Purchase Tax Report", category: "Taxation", section: "general" },
  { code: "102", title: "Tax Summary", category: "Taxation", section: "general" },
  { code: "103", title: "Sales by CNIC (Taxation)", category: "Taxation", section: "general" },
  // General Reports - Management
  { code: "121", title: "Profit & Loss Account", category: "Management", section: "general" },
  { code: "123", title: "Profit & Loss Account Summary", category: "Management", section: "general" },
  { code: "125", title: "Profit & Loss Account Detailed", category: "Management", section: "general" },
  { code: "127", title: "Income Statement", category: "Management", section: "general" },
  { code: "130", title: "Profit & Loss (By Project)", category: "Management", section: "general" },
  { code: "129", title: "Balance Sheet", category: "Management", section: "general" },
  { code: "135", title: "Nominal Activities", category: "Management", section: "general" },
  { code: "244", title: "Product Transaction Detail", category: "Management", section: "general" },
  { code: "258", title: "Expenses by Nominal Account", category: "Management", section: "general" },
  { code: "265", title: "Solar Washing & Complaints", category: "Management", section: "general" },
  { code: "307", title: "Budget Income Statement", category: "Management", section: "general" },
  { code: "381", title: "Depreciation Details", category: "Management", section: "general" },
  { code: "383", title: "Fixed Assets Details", category: "Management", section: "general" },
  // General Reports - Assets
  { code: "A01", title: "Assets List", category: "Assets", section: "general" },
  { code: "A02", title: "Assets by Category", category: "Assets", section: "general" },
  { code: "A03", title: "Assets Valuation Summary", category: "Assets", section: "general" },
  // Analytical Reports
  { code: "200", title: "Sales Trend Analysis", category: "Sales", section: "analytical" },
  { code: "201", title: "Customer Revenue Analysis", category: "Sales", section: "analytical" },
  { code: "202", title: "Sales Growth Report", category: "Sales", section: "analytical" },
  { code: "203", title: "Top Selling Products", category: "Sales", section: "analytical" },
  { code: "210", title: "Purchase Trend Analysis", category: "Purchases", section: "analytical" },
  { code: "211", title: "Supplier Spending Analysis", category: "Purchases", section: "analytical" },
  { code: "272", title: "Bills Data", category: "Purchases", section: "analytical" },
  { code: "220", title: "Cash Flow Analysis", category: "Cash & Bank", section: "analytical" },
  { code: "221", title: "Bank Balance Trend", category: "Cash & Bank", section: "analytical" },
  { code: "230", title: "Inventory Aging Report", category: "Inventory", section: "analytical" },
  { code: "231", title: "Stock Movement Analysis", category: "Inventory", section: "analytical" },
  { code: "232", title: "Dead Stock Report", category: "Inventory", section: "analytical" },
  { code: "240", title: "Profitability Analysis", category: "Management", section: "analytical" },
  { code: "241", title: "Expense Trend Analysis", category: "Management", section: "analytical" },
  { code: "242", title: "Revenue vs Expense Comparison", category: "Management", section: "analytical" },
];

const OPEN_REPORT_KEY = "reports-open-report-v1";

function readOpenReport(): Report | null {
  try {
    const code = sessionStorage.getItem(OPEN_REPORT_KEY);
    return code ? allReports.find(report => report.code === code) || null : null;
  } catch {
    return null;
  }
}

const generalCategories = ["Favourites", "Sales", "Purchases", "Combined Statements", "Cash & Bank", "Inventory", "Taxation", "Management", "Assets"];
const analyticalCategories = ["Favourites", "Sales", "Purchases", "Cash & Bank", "Inventory", "Management"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type MonthlyReportRow = { month: string; monthStart: string; sales: number; expenses: number };

// Build monthly data from real invoices/expenses/bills. The year is part of the
// key so January 2025 and January 2026 can never be combined accidentally.
function buildMonthlyData(invoices: Invoice[], expenses: Expense[], bills: Bill[], inventory: InventoryItem[] = []) {
  const rows = new Map<string, MonthlyReportRow>();
  const rowFor = (dateValue: string) => {
    const date = parseDateSafe(dateValue);
    if (!date) return null;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const existing = rows.get(key) || {
      month: `${MONTHS[date.getMonth()]} ${date.getFullYear()}`,
      monthStart: `${key}-01`, sales: 0, expenses: 0,
    };
    rows.set(key, existing);
    return existing;
  };

  invoices.filter(countsAsSale).forEach(inv => {
    const row = rowFor(inv.date);
    if (row) row.sales += saleAmount(inv, inventory);
  });

  expenses.forEach(exp => {
    const row = rowFor(exp.date);
    if (row) row.expenses += exp.amount;
  });

  bills.forEach(bill => {
    const row = rowFor(bill.date);
    if (row) row.expenses += bill.amount;
  });

  return Array.from(rows.values()).sort((a, b) => a.monthStart.localeCompare(b.monthStart));
}

// --- Date Picker ---
function DateRangePicker({ from, to, onFromChange, onToChange }: {
  from: Date | undefined; to: Date | undefined;
  onFromChange: (d: Date | undefined) => void; onToChange: (d: Date | undefined) => void;
}) {
  const { formatDate } = useSettings();
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className={cn("w-[150px] justify-start text-left font-normal text-xs", !from && "text-muted-foreground")}>
            <CalendarIcon className="w-3.5 h-3.5 mr-1" />
            {from ? formatDate(from) : "From date"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar mode="single" selected={from} onSelect={onFromChange} initialFocus className="p-3 pointer-events-auto" />
        </PopoverContent>
      </Popover>
      <span className="text-muted-foreground text-xs">to</span>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className={cn("w-[150px] justify-start text-left font-normal text-xs", !to && "text-muted-foreground")}>
            <CalendarIcon className="w-3.5 h-3.5 mr-1" />
            {to ? formatDate(to) : "To date"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar mode="single" selected={to} onSelect={onToChange} initialFocus className="p-3 pointer-events-auto" />
        </PopoverContent>
      </Popover>
    </div>
  );
}

// --- Export helpers ---
function exportTablePrint(title: string, dateRange: string, tableHtml: string, companyName: string, extraHtml?: string) {
  // Turn editable fields into plain text before opening the isolated print document.
  const printableFields = (html: string) => html.replace(/<input\b([^>]*)>/gi, (_input, attrs: string) => {
    const valueMatch = attrs.match(/\bvalue=(?:"([^"]*)"|'([^']*)')/i);
    const placeholderMatch = attrs.match(/\bplaceholder=(?:"([^"]*)"|'([^']*)')/i);
    const value = valueMatch?.[1] ?? valueMatch?.[2] ?? placeholderMatch?.[1] ?? placeholderMatch?.[2] ?? "";
    return `<span class="print-field-value">${value || "—"}</span>`;
  });
  // Remove controls so nothing spills outside the page. Keep chart SVGs for the statement.
  const cleanHtml = tableHtml
    ? printableFields(tableHtml).replace(/<button[\s\S]*?<\/button>/gi, "")
    : "";
  const extraContainsCharts = (extraHtml || "").includes("report-pl-charts");
  const cleanExtra = (extraHtml || "")
    .replace(/<input[^>]*>/gi, "")
    .replace(/<button\b[^>]*>/gi, '<div class="print-balance-card">')
    .replace(/<\/button>/gi, "</div>")
    .replace(extraContainsCharts ? /$^/ : /<svg[\s\S]*?<\/svg>/gi, "");
  // Panel reports (e.g. Income Statement) ship their own header + cards markup.
  const isPanel = !cleanHtml.trim().toLowerCase().startsWith("<table");
  const isSiteStatement = cleanHtml.includes("site-statement-print");
  const isInvoicePnl = cleanHtml.includes("invoice-pnl-print");
  const isProfitLossSummary = cleanHtml.includes("pl-summary-print");
  const content = `<html><head><title>${title}</title>
    <style>
      @page { size: A4 ${isInvoicePnl ? "landscape" : "portrait"}; margin: ${isInvoicePnl ? "8mm" : "10mm"}; }
      :root {
        --background: 0 0% 100%; --foreground: 217 33% 17%; --card: 0 0% 100%;
        --muted: 210 40% 96%; --muted-foreground: 215 16% 47%; --border: 214 32% 91%;
        --primary: 215 71% 32%; --destructive: 0 72% 51%; --warning: 38 92% 50%;
        --accent: 188 86% 36%; --success: 142 71% 36%;
      }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { font-family: Arial, sans-serif; padding: ${isPanel ? "0" : "16px"}; color: #222; font-size: 12px; margin: 0; }
      .header { text-align: center; margin-bottom: 20px; }
      .header h1 { font-size: 22px; font-weight: bold; margin: 0; }
      .header h2 { font-size: 16px; font-weight: normal; margin: 6px 0; color: #333; }
      .meta { font-size: 11px; color: #666; margin-bottom: 16px; }
      table { width: 100%; max-width: 100%; border-collapse: collapse; ${isPanel ? "" : "table-layout: fixed;"} }
      th, td { overflow-wrap: break-word; word-break: break-word; }
      ${isPanel ? "" : `
      th { background: #f3f4f6; text-align: left; padding: 6px 8px; font-size: 11px; border: 1px solid #ddd; }
      td { padding: 5px 8px; font-size: 11px; border: 1px solid #eee; }
      th:first-child, td:first-child { width: 34px; text-align: center; padding-left: 2px; padding-right: 2px; }
      `}
      .text-right { text-align: right; }
      tfoot td { font-weight: bold; border-top: 2px solid #333; background: #f9f9f9; }
      .footer { margin-top: 20px; font-size: 10px; color: #999; text-align: center; }
      /* Report 130 site statement has a self-contained print layout. */
      #report-print-table.site-statement-print {
        display: block; position: relative; width: 100%; padding: 7mm 8mm 5mm !important;
        border: 1px solid #cbd5e1 !important; background: #fff !important; color: #172033;
        font-family: Arial, sans-serif; box-shadow: none !important;
      }
      .site-statement-print .statement-accent { position: absolute; inset: 0 0 auto; height: 4px; background: #174a8b; }
      .site-statement-print .statement-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12mm; padding: 2mm 0 4mm; border-bottom: 2px solid #d8e3f1; }
      .site-statement-print .statement-header > div:last-child { text-align: right; min-width: 43mm; }
      .site-statement-print .statement-report-code { margin: 0 0 1mm; color: #174a8b; font-size: 8px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-header h2 { margin: 0; color: #172033; font-size: 20px; line-height: 1.1; font-weight: 800; text-transform: uppercase; }
      .site-statement-print .statement-subtitle { margin: 1.5mm 0 0; color: #526071; font-size: 8px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-badge { display: inline-block; padding: 1.5mm 3mm; border-radius: 2px; background: #174a8b; color: #fff; font-size: 8px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-ref { margin: 2mm 0 .5mm; color: #334155; font-size: 9px; font-weight: 700; }
      .site-statement-print .statement-date { margin: 0; color: #64748b; font-size: 8px; }
      .site-statement-print .statement-section { margin-top: 4mm; break-inside: avoid; }
      .site-statement-print .statement-section-title { margin: 0; padding: 2mm 3mm; border-left: 4px solid #174a8b; background: #eaf1f9; color: #174a8b; font-size: 9px; font-weight: 800; text-transform: uppercase; }
      .site-statement-print .statement-site-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: 5mm; row-gap: 3mm; padding: 4mm 3mm 1mm; }
      .site-statement-print .statement-field { min-width: 0; padding-bottom: 1.5mm; border-bottom: 1px solid #cbd5e1; }
      .site-statement-print .statement-field-label { margin: 0 0 1mm; color: #174a8b; font-size: 7px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-field-text, .site-statement-print .print-field-value { display: block; min-height: 4mm; color: #172033; font-size: 9px; line-height: 1.3; font-weight: 700; overflow-wrap: anywhere; }
      .site-statement-print .statement-table { width: 100%; margin-top: 2.5mm; table-layout: fixed; border-collapse: collapse; border-top: 2px solid #174a8b; }
      .site-statement-print .statement-table th { padding: 2mm 3mm; border: 1px solid #174a8b; background: #174a8b; color: #fff; font-size: 8px; font-weight: 700; text-align: left; }
      .site-statement-print .statement-table th:last-child { width: 43mm; text-align: right; }
      .site-statement-print .statement-table td { padding: 1.7mm 3mm; border: 1px solid #dbe2ea; color: #243247; font-size: 8.5px; }
      .site-statement-print .statement-table td:last-child { width: 43mm; text-align: right; font-weight: 700; white-space: nowrap; }
      .site-statement-print .statement-total td { background: #eaf1f9; color: #172033; font-weight: 800; }
      .site-statement-print .statement-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin-top: 4mm; border: 1px solid #cbd5e1; break-inside: avoid; }
      .site-statement-print .statement-summary > div { padding: 3.5mm; text-align: center; border-right: 1px solid #cbd5e1; background: #f8fafc; }
      .site-statement-print .statement-summary > div:last-child { border-right: 0; border-bottom: 3px solid #178451; }
      .site-statement-print .statement-summary-label { margin: 0 0 1mm; color: #174a8b; font-size: 7px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-summary-value { margin: 0; color: #172033; font-size: 14px; line-height: 1.2; font-weight: 800; }
      .site-statement-print .statement-summary-note { margin: 1mm 0 0; color: #526071; font-size: 8px; font-weight: 700; }
      .site-statement-print .statement-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3mm; margin-top: 4mm; break-inside: avoid; }
      .site-statement-print .statement-chart { height: 52mm; padding: 3mm; border: 1px solid #cbd5e1; overflow: hidden; }
      .site-statement-print .statement-chart-title { margin: 0 0 2mm; color: #174a8b; font-size: 8px; font-weight: 800; text-align: center; text-transform: uppercase; }
      .site-statement-print .statement-chart .recharts-responsive-container { width: 100% !important; height: 43mm !important; }
      .site-statement-print .statement-signatures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12mm; padding-top: 8mm; break-inside: avoid; }
      .site-statement-print .statement-signature-line { height: 7mm; border-bottom: 1px solid #94a3b8; }
      .site-statement-print .statement-signature-label { display: flex; justify-content: space-between; padding-top: 1.5mm; color: #64748b; font-size: 7px; font-weight: 700; text-transform: uppercase; }
      .site-statement-print .statement-footer { display: flex; justify-content: space-between; gap: 8mm; margin-top: 5mm; padding-top: 2mm; border-top: 1px solid #cbd5e1; color: #64748b; font-size: 7px; text-transform: uppercase; }
      ${isPanel && !isSiteStatement ? `
      /* Professional A4 treatment for structured financial statements */
      #report-print-table {
        border: 1px solid #d7deea;
        border-radius: 0;
        overflow: hidden;
        background: #fff;
      }
      #report-print-table > div:first-child {
        padding: 15px 18px !important;
        background: #173f83 !important;
        border-bottom: 4px solid #d7a62f;
        text-align: center !important;
      }
      #report-print-table > div:first-child h2 { font-size: 17px !important; letter-spacing: .04em; text-align: center !important; }
      #report-print-table > div:first-child p { text-align: center !important; }
      #report-print-table [style*="display: grid"] {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 7px !important;
        padding: 10px 12px !important;
        background: #f4f7fb;
        border-bottom: 1px solid #d7deea;
      }
      #report-print-table [style*="display: grid"] > div {
        min-height: 68px;
        padding: 7px 9px !important;
        border: 1px solid #d7deea !important;
        border-left: 3px solid #1d4ed8 !important;
        border-radius: 3px !important;
        background: #fff !important;
        break-inside: avoid;
      }
      #report-print-table [style*="display: grid"] > div > div:nth-child(2) { font-size: 14px !important; }
      #report-print-table .overflow-x-auto { overflow: visible !important; }
      #report-print-table table { table-layout: fixed; }
      #report-print-table th {
        padding: 6px 9px !important;
        color: #27364d !important;
        background: #e9eef6 !important;
        border-color: #cbd5e1 !important;
        font-size: 9.5px !important;
      }
      #report-print-table td {
        padding-top: 5px !important;
        padding-bottom: 5px !important;
        font-size: 10px !important;
      }
      #report-print-table th:nth-child(1) { width: auto !important; }
      #report-print-table th:nth-child(2) { width: 32mm !important; }
      #report-print-table th:nth-child(3) { width: 36mm !important; }
      #report-print-table th:nth-child(4) { width: 19mm !important; }
      #report-print-table td, #report-print-table th { white-space: normal !important; }
      #report-print-table td:nth-child(n+2) { white-space: nowrap !important; }
      #report-print-table tbody tr { break-inside: avoid; }
      #report-print-table > div:last-child {
        padding: 8px 12px !important;
        background: #f8fafc;
        font-size: 8.5px !important;
        line-height: 1.45;
      }
      .footer { margin-top: 8px; color: #64748b; }
      ` : !isPanel ? `
      /* Reconciliation panel print styles */
      #report-reconciliation-panel {
        margin-top: 18px;
        border: 1px solid #d7deea;
        border-radius: 6px;
        overflow: hidden;
        background: #fff;
        page-break-inside: avoid;
      }
      #report-reconciliation-panel > div:first-child {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        background: #f8fafc;
        border-bottom: 1px solid #d7deea;
      }
      #report-reconciliation-panel h3 { font-size: 12px; margin: 0; color: #1e293b; }
      #report-reconciliation-panel p { margin: 0; font-size: 10px; color: #64748b; }
      #report-reconciliation-panel [style*="display: grid"] {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 8px !important;
        padding: 10px 12px !important;
        background: #f4f7fb;
        border-bottom: 1px solid #d7deea;
      }
      #report-reconciliation-panel [style*="display: grid"] > div {
        padding: 8px !important;
        border: 1px solid #d7deea !important;
        border-left: 3px solid #1d4ed8 !important;
        border-radius: 3px !important;
        background: #fff !important;
        break-inside: avoid;
      }
      #report-reconciliation-panel [style*="display: grid"] > div > div:first-child {
        font-size: 9px !important;
        text-transform: uppercase;
        color: #64748b;
        margin-bottom: 4px;
      }
      #report-reconciliation-panel [style*="display: grid"] > div > div:nth-child(2) {
        font-size: 13px !important;
        font-weight: bold;
        color: #1e293b;
      }
      #report-reconciliation-panel .space-y-2 {
        padding: 10px 12px !important;
      }
      #report-reconciliation-panel .space-y-2 > div {
        margin-bottom: 8px;
      }
      #report-reconciliation-panel .h-1\.5 {
        height: 6px;
        background: #e2e8f0;
        border-radius: 3px;
        overflow: hidden;
      }
      #report-reconciliation-panel .h-1\.5 > div {
        height: 100%;
        border-radius: 3px;
      }
      #report-reconciliation-panel .text-xs { font-size: 10px; }
      #report-reconciliation-panel .text-sm { font-size: 11px; }
      #report-reconciliation-panel .font-semibold { font-weight: 600; }
      #report-reconciliation-panel .font-bold { font-weight: 700; }
      #report-reconciliation-panel .tabular-nums { font-variant-numeric: tabular-nums; }
      #report-reconciliation-panel .text-muted-foreground { color: #64748b; }
      #report-reconciliation-panel .text-amber-600 { color: #d97706; }
      #report-reconciliation-panel .border-t { border-top: 1px solid #d7deea; }
      #report-reconciliation-panel .pt-2 { padding-top: 8px; }
      #report-reconciliation-panel .pb-4 { padding-bottom: 12px; }
      ` : ""}
      ${isInvoicePnl ? `
      /* Report 130: wide invoice profitability schedule */
      body { background: #fff; color: #172033; font-family: Arial, sans-serif; }
      #report-print-table.invoice-pnl-print {
        width: 100%; max-width: 100%; border: 1px solid #b9c7da; background: #fff; overflow: hidden;
      }
      #report-print-table.invoice-pnl-print > div:first-child {
        position: relative; padding: 4mm 6mm 3mm !important; background: #174a8b !important;
        border: 0; border-bottom: 1.5mm solid #d7a62f; color: #fff; text-align: left !important;
      }
      #report-print-table.invoice-pnl-print > div:first-child::after {
        content: "FINANCIAL PERFORMANCE REPORT"; position: absolute; right: 6mm; top: 4mm;
        padding: 1.5mm 2.5mm; border: 1px solid rgba(255,255,255,.55); color: #fff;
        font-size: 6.5pt; font-weight: 700; letter-spacing: .08em;
      }
      #report-print-table.invoice-pnl-print > div:first-child h2 {
        margin: 0 0 .8mm !important; color: #fff !important; font-size: 17pt !important;
        line-height: 1.1; letter-spacing: 0; text-align: left !important;
      }
      #report-print-table.invoice-pnl-print > div:first-child p {
        display: inline; margin: 0 3mm 0 0 !important; color: #fff !important;
        font-size: 9pt !important; text-align: left !important;
      }
      #report-print-table.invoice-pnl-print > div:first-child p:last-child { color: #e8eef7 !important; }
      #report-print-table.invoice-pnl-print .overflow-x-auto { width: 100% !important; max-width: 100% !important; overflow: hidden !important; }
      #report-print-table.invoice-pnl-print table {
        display: table !important; width: 100% !important; min-width: 100% !important; max-width: none !important;
        table-layout: fixed !important; border-collapse: collapse !important;
      }
      #report-print-table.invoice-pnl-print thead { display: table-header-group; }
      #report-print-table.invoice-pnl-print th {
        padding: 1.8mm 1.2mm !important; border: 0 !important; border-right: 1px solid #c6d1df !important;
        border-bottom: 1px solid #aab9cc !important; background: #e8eef6 !important; color: #26384f !important;
        font-size: 7.6pt !important; line-height: 1.1; font-weight: 700; white-space: normal !important;
        overflow-wrap: normal !important; word-break: normal !important;
      }
      #report-print-table.invoice-pnl-print td {
        padding: 1.35mm 1.2mm !important; border: 0 !important; border-right: 1px solid #e1e7ef !important;
        border-bottom: 1px solid #d8e0ea !important; color: #0f1b2d !important; font-size: 7.5pt !important;
        line-height: 1.1; vertical-align: middle; white-space: normal !important; overflow-wrap: anywhere !important;
        font-weight: 700 !important;
      }
      #report-print-table.invoice-pnl-print th { font-weight: 800 !important; color: #10233c !important; }
      #report-print-table.invoice-pnl-print td span,
      #report-print-table.invoice-pnl-print td div { font-weight: 700 !important; color: #0f1b2d !important; }

      #report-print-table.invoice-pnl-print tbody tr:nth-child(even) td { background: #f6f8fb !important; }
      #report-print-table.invoice-pnl-print tbody tr { break-inside: avoid; page-break-inside: avoid; }
      #report-print-table.invoice-pnl-print .invoice-project-site { display: none !important; }
      #report-print-table.invoice-pnl-print th:nth-child(1), #report-print-table.invoice-pnl-print tbody td:nth-child(1) { width: 3% !important; text-align: center !important; }
      #report-print-table.invoice-pnl-print th:nth-child(2), #report-print-table.invoice-pnl-print tbody td:nth-child(2) { width: 7% !important; white-space: nowrap !important; }
      #report-print-table.invoice-pnl-print th:nth-child(3), #report-print-table.invoice-pnl-print tbody td:nth-child(3) { width: 7% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(4), #report-print-table.invoice-pnl-print tbody td:nth-child(4) { width: 8% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(5), #report-print-table.invoice-pnl-print tbody td:nth-child(5) { width: 18% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(7), #report-print-table.invoice-pnl-print tbody td:nth-child(7) { width: 10% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(8), #report-print-table.invoice-pnl-print tbody td:nth-child(8) { width: 8% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(9), #report-print-table.invoice-pnl-print tbody td:nth-child(9) { width: 10% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(10), #report-print-table.invoice-pnl-print tbody td:nth-child(10) { width: 10% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(11), #report-print-table.invoice-pnl-print tbody td:nth-child(11) { width: 11% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(12), #report-print-table.invoice-pnl-print tbody td:nth-child(12) { width: 8% !important; }
      #report-print-table.invoice-pnl-print th:nth-child(n+7), #report-print-table.invoice-pnl-print tbody td:nth-child(n+7) {
        text-align: right !important; white-space: nowrap !important; font-variant-numeric: tabular-nums;
      }
      #report-print-table.invoice-pnl-print .invoice-expand-icon,
      #report-print-table.invoice-pnl-print .invoice-detail-row { display: none !important; }
      #report-print-table.invoice-pnl-print .print-field-value {
        display: block; min-width: 0; color: #0f1b2d; font-size: 7.5pt; text-align: right; white-space: nowrap; font-weight: 700;
      }
      #report-print-table.invoice-pnl-print tfoot { display: table-row-group; }
      #report-print-table.invoice-pnl-print .invoice-screen-total-row { display: none !important; }
      #report-print-table.invoice-pnl-print .invoice-print-total-row { display: table-row !important; }
      #report-print-table.invoice-pnl-print tfoot td {
        padding: 2.5mm .8mm !important; border-top: 1mm solid #174a8b !important;
        border-bottom: 0 !important; background: #dfe9f5 !important; color: #102a4d !important; font-size: 6.4pt !important;
        line-height: 1.15 !important; letter-spacing: 0 !important; white-space: nowrap !important; font-weight: 800 !important;
      }
      #report-print-table.invoice-pnl-print tfoot td:first-child { text-align: left !important; }
      #report-print-table.invoice-pnl-print tfoot td:last-child { padding-left: .4mm !important; padding-right: .4mm !important; text-align: center !important; }
      .footer { margin-top: 3mm; color: #65758b; font-size: 6.5pt; text-transform: uppercase; letter-spacing: .05em; }
      ` : ""}
      ${isProfitLossSummary ? `
      /* Report 121: strong, legible summary print */
      #report-print-table.pl-summary-print,
      #report-print-table.pl-summary-print * { color: #111827 !important; }
      #report-print-table.pl-summary-print > div:first-child,
      #report-print-table.pl-summary-print > div:first-child * { color: #fff !important; }
      #report-print-table.pl-summary-print th,
      #report-print-table.pl-summary-print td,
      #report-print-table.pl-summary-print p,
      #report-print-table.pl-summary-print span,
      #report-print-table.pl-summary-print [style*="font-size"] { font-weight: 700 !important; }
      #report-print-table.pl-summary-print th { font-weight: 800 !important; }
      #report-print-table.pl-summary-print tbody tr[style*="background"] td { font-weight: 800 !important; }
      #report-outstanding-note, #report-outstanding-note * { font-weight: 700 !important; }
      #report-outstanding-note > p:first-child,
      #report-outstanding-note .grid > div > p:nth-child(2) { font-weight: 800 !important; }
      ` : ""}
      /* Outstanding balances note (Report 121) */
      #report-outstanding-note {
        margin-top: 6mm; padding: 4mm 5mm; border: 1px solid #cbd5e1; border-radius: 4px;
        background: #f8fafc; page-break-inside: avoid;
      }
      #report-outstanding-note > p:first-child {
        margin: 0 0 3mm; font-size: 11px; font-weight: 700; color: #174a8b; text-transform: uppercase; letter-spacing: .04em;
      }
      #report-outstanding-note .grid {
        display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 4mm !important;
      }
      #report-outstanding-note .grid > div {
        padding: 3mm; border: 1px solid #dbe3ee; border-left: 3px solid #174a8b; border-radius: 3px; background: #fff;
      }
      #report-outstanding-note .grid > div > p:first-child { margin: 0 0 1.5mm; font-size: 9px; color: #64748b; text-transform: uppercase; }
      #report-outstanding-note .grid > div > p:nth-child(2) { margin: 0; font-size: 12px; font-weight: 700; color: #1e293b; }
      #report-outstanding-note .grid > div > p:nth-child(n+3) { display: none; }
      #report-outstanding-note > p:last-child { margin: 3mm 0 0; font-size: 9px; color: #64748b; font-style: italic; }
      /* Report 121 printable charts */
      #report-pl-charts { margin-top: 6mm; }
      #report-pl-charts > div {
        margin-bottom: 6mm; padding: 4mm !important; border: 1px solid #cbd5e1 !important;
        border-radius: 3px !important; background: #fff !important; box-shadow: none !important;
        break-inside: avoid; page-break-inside: avoid;
      }
      #report-pl-charts .pl-chart-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; margin-bottom: 2mm; }
      #report-pl-charts .pl-chart-header h2 { margin: 0; color: #172033; font-size: 13px; font-weight: 800; }
      #report-pl-charts .pl-chart-header p { margin: 1mm 0 0; color: #64748b; font-size: 8px; }
      #report-pl-charts .pl-chart-date { flex: 0 0 auto; margin: 0 !important; color: #174a8b !important; font-size: 8px !important; font-weight: 700; text-align: right; }
      #report-pl-charts .recharts-responsive-container { width: 100% !important; height: 72mm !important; }
      #report-pl-charts svg { width: 100% !important; max-width: 100%; }
      @media print {

        body { padding: 0; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
        #report-print-table.site-statement-print { border: 0 !important; }
        .site-statement-print .statement-section, .site-statement-print .statement-summary,
        .site-statement-print .statement-charts, .site-statement-print .statement-signatures { break-inside: avoid; page-break-inside: avoid; }
      }
    </style></head><body>
    ${isPanel ? "" : `<div class="header"><h1>${companyName}</h1><h2>${title}</h2></div>
    <div class="meta">Period: ${dateRange} | Generated: ${new Date().toLocaleString()}</div>`}
    ${cleanHtml}
    ${cleanExtra}
    <div class="footer">Generated by K&S Solar Accounts</div>
    </body></html>`;
  const win = window.open("", "_blank");
  if (win) { win.document.write(content); win.document.close(); setTimeout(() => win.print(), 500); }
}


function exportCSV(report: Report, data: MonthlyReportRow[], dateRange: string) {
  const header = "Month,Sales,Expenses,Net\n";
  const rows = data.map(d => `${d.month},${d.sales},${d.expenses},${d.sales - d.expenses}`).join("\n");
  const csv = `Report: ${report.code} - ${report.title}\nPeriod: ${dateRange}\n\n${header}${rows}`;
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${report.code}_${report.title.replace(/\s+/g, "_")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportVisibleTableCSV(report: Report, dateRange: string) {
  const table = document.getElementById("report-print-table");
  if (!(table instanceof HTMLTableElement)) return false;
  const rows = Array.from(table.querySelectorAll("tr")).map(row =>
    Array.from(row.querySelectorAll("th,td")).map(cell => {
      const value = (cell.textContent || "").replace(/\s+/g, " ").trim();
      return `"${value.replace(/"/g, '""')}"`;
    }).join(",")
  );
  const blob = new Blob([`Report,${report.code} - ${report.title}\nPeriod,${dateRange}\n\n${rows.join("\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.code}_${report.title.replace(/\s+/g, "_")}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  return true;
}

function exportPDF(report: Report, data: MonthlyReportRow[], dateRange: string) {
  const content = `
    <html><head><title>${report.code} - ${report.title}</title>
    <style>
      body { font-family: Arial, sans-serif; padding: 40px; color: #333; }
      h1 { color: #1a56db; font-size: 22px; margin-bottom: 4px; }
      .subtitle { color: #666; font-size: 13px; margin-bottom: 24px; }
      table { width: 100%; border-collapse: collapse; margin-top: 16px; }
      th { background: #f3f4f6; text-align: left; padding: 10px; font-size: 13px; border-bottom: 2px solid #e5e7eb; }
      td { padding: 10px; font-size: 13px; border-bottom: 1px solid #e5e7eb; }
      .text-right { text-align: right; }
      .positive { color: #16a34a; }
      .negative { color: #dc2626; }
      .footer { margin-top: 30px; font-size: 11px; color: #999; border-top: 1px solid #e5e7eb; padding-top: 10px; }
    </style></head><body>
    <h1>${report.code} - ${report.title}</h1>
    <div class="subtitle">Period: ${dateRange} | Generated: ${format(new Date(), "dd MMM yyyy HH:mm")}</div>
    <table>
      <thead><tr><th>Month</th><th class="text-right">Sales</th><th class="text-right">Expenses</th><th class="text-right">Net</th></tr></thead>
      <tbody>
        ${data.map(d => `<tr><td>${d.month}</td><td class="text-right">${d.sales.toLocaleString()}</td><td class="text-right">${d.expenses.toLocaleString()}</td><td class="text-right ${d.sales - d.expenses >= 0 ? 'positive' : 'negative'}">${(d.sales - d.expenses).toLocaleString()}</td></tr>`).join("")}
      </tbody>
    </table>
    <div class="footer">CloudBooks Reports — Auto-generated</div>
    </body></html>
  `;
  const win = window.open("", "_blank");
  if (win) {
    win.document.write(content);
    win.document.close();
    setTimeout(() => { win.print(); }, 500);
  }
}

// --- Report List ---
function ReportList({ reports, onSelect, favorites, onToggleFav }: {
  reports: Report[]; onSelect: (r: Report) => void;
  favorites: string[]; onToggleFav: (code: string) => void;
}) {
  const mid = Math.ceil(reports.length / 2);
  const col1 = reports.slice(0, mid);
  const col2 = reports.slice(mid);

  if (reports.length === 0) {
    return <p className="text-muted-foreground text-sm py-6 text-center">No reports in this category</p>;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8">
      {[col1, col2].map((col, ci) => (
        <div key={ci}>
          {col.map((r) => (
            <div key={r.code} className="flex items-center gap-3 w-full px-3 py-2.5 border-b border-border/50 hover:bg-muted/50 transition-colors group">
              <span className="text-xs text-muted-foreground font-mono w-8 shrink-0">{r.code}</span>
              <button onClick={() => onSelect(r)} className="text-sm text-primary font-medium group-hover:underline flex-1 text-left">
                {r.title}
              </button>
              <button onClick={(e) => { e.stopPropagation(); onToggleFav(r.code); }} className="shrink-0">
                <Star className={`w-4 h-4 transition-colors ${favorites.includes(r.code) ? "text-amber-500 fill-amber-500" : "text-muted-foreground/30 hover:text-amber-400"}`} />
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// --- Income Statement (Profit & Loss) ---
// All operating expenses are shown under a single "Operating expenses" section.
function classifyExpenseCategory(_category: string): "administrative" {
  return "administrative";
}


function parseDateSafe(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

function inRange(value: string | undefined, from?: Date, to?: Date) {
  const d = parseDateSafe(value);
  if (!d) return !from && !to; // undated rows only in "All Time"
  if (from && d < new Date(from.getFullYear(), from.getMonth(), from.getDate())) return false;
  if (to && d > new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999)) return false;
  return true;
}

type StatementRow = {
  key: string;
  label: string;
  indent: 0 | 1 | 2 | 3;
  /** Small grey helper text under the label */
  note?: string;
  /** Value shown in the inner (detail) column */
  detail?: number;
  /** Value shown in the outer (total) column */
  total?: number;
  bold?: boolean;
  /** Section heading style (tinted background) */
  heading?: boolean;
  /** Highlighted result row */
  highlight?: boolean;
  /** Draw a top border above the numeric cell (sub-total rule) */
  ruleDetail?: boolean;
  ruleTotal?: boolean;
  /** Double underline (final figure) */
  doubleRule?: boolean;
  /** % of net sales shown in its own column */
  pct?: number;
  /** Colour negative values red / positive green */
  signed?: boolean;
};

function IncomeStatement({
  report, invoices, expenses, bills, inventory, getAvgCost, fromDate, toDate, dateRange, companyName,
  salesTaxRate = 0, incomeTaxRate = 0, onStats,
}: {
  report: Report;
  invoices: Invoice[];
  expenses: Expense[];
  bills: Bill[];
  inventory: InventoryItem[];
  getAvgCost: (item: InventoryItem) => number;
  fromDate?: Date;
  toDate?: Date;
  dateRange: string;
  companyName: string;
  /** % of gross sales treated as sales tax and excluded from revenue */
  salesTaxRate?: number;
  /** % income tax applied on profit before tax */
  incomeTaxRate?: number;
  /** Lifts the computed P&L figures up so charts can use them */
  onStats?: (s: { netSales: number; costOfSales: number; grossIncome: number; operatingExpenses: number; incomeTax: number; netIncome: number }) => void;
}) {
  const { formatCurrency, formatDate } = useSettings();
  const detailed = report.code === "125";
  const summaryOnly = report.code === "123";

  const statement = useMemo(() => {
    const invById = new Map(inventory.map(i => [i.id, i]));
    const invByName = new Map(inventory.map(i => [normName(i.name), i]));

    const costOfInventoryId = (id?: string, description?: string) => {
      const item = (id && invById.get(id)) || (description ? invByName.get(normName(description)) : undefined);
      if (!item) return 0;
      // Cost of goods = main inventory cost price (fallback to avg purchase cost)
      const cp = Number(item.costPrice) || 0;
      return cp > 0 ? cp : getAvgCost(item);
    };


    const lineCost = (line: Invoice["items"][number]) => {
      if (line.adhocLines && line.adhocLines.length > 0) {
        const perBundle = line.adhocLines.reduce(
          (s, l) => s + (l.qty || 0) * costOfInventoryId(l.itemId),
          0
        );
        return perBundle * (line.qty || 1);
      }
      return (line.qty || 0) * costOfInventoryId(line.inventoryItemId, line.description);
    };

    const periodInvoices = uniqueInvoicesById(invoices.filter(i => inRange(i.date, fromDate, toDate)));
    const sales = periodInvoices.filter(i => !i.isReturn && i.status !== "returned" && countsAsSale(i));
    const returns = periodInvoices.filter(i => i.isReturn || i.status === "returned");

    // Discounts are booked as an expense ("Sales Discount"), so revenue must be
    // gross of discount — otherwise the same discount is deducted twice.
    const invoiceDiscountTotal = (inv: any) => {
      const itemDisc = (inv.items || []).reduce(
        (s: number, it: any) => s + (it.qty || 0) * (it.rate || 0) * ((it.discount || 0) / 100),
        0
      );
      return itemDisc + (Number(inv.discount) || 0);
    };
    const salesDiscountAddBack = sales.reduce((s, i) => s + invoiceDiscountTotal(i), 0);
    const returnsDiscountAddBack = returns.reduce((s, i) => s + Math.abs(invoiceDiscountTotal(i)), 0);

    const grossSalesRaw = sales.reduce((s, i) => s + saleAmount(i, inventory), 0) + salesDiscountAddBack;
    const salesReturnsRaw = returns.reduce((s, i) => s + Math.abs(saleAmount(i, inventory)), 0) + returnsDiscountAddBack;

    // Sales tax is treated as included in invoice amounts; exclude it to get net (tax-exclusive) revenue.
    const stRate = Math.max(0, salesTaxRate) / 100;
    const grossSales = stRate > 0 ? grossSalesRaw / (1 + stRate) : grossSalesRaw;
    const salesReturns = stRate > 0 ? salesReturnsRaw / (1 + stRate) : salesReturnsRaw;
    const salesTaxExcluded = (grossSalesRaw - salesReturnsRaw) - (grossSales - salesReturns);
    const netSales = grossSales - salesReturns;
    const carriedOldBalance = [...sales, ...returns].reduce((s, i) => s + oldBalanceAmount(i, inventory), 0);

    const cogsSales = sales.reduce((s, i) => s + (i.items || []).reduce((t, l) => t + lineCost(l), 0), 0);
    const cogsReturns = returns.reduce((s, i) => s + (i.items || []).reduce((t, l) => t + Math.abs(lineCost(l)), 0), 0);
    let costOfSales = cogsSales - cogsReturns;

    // Purchases are not interchangeable with COGS: bills may include assets,
    // services, or stock that remains unsold. Keep zero cost visible rather
    // than fabricating cost of sales from all purchases.
    const periodBills = bills.filter(b => inRange(b.date, fromDate, toDate));
    const purchasesTotal = periodBills.reduce((s, b) => s + (b.amount || 0), 0);
    const usedPurchasesFallback = false;

    const grossIncome = netSales - costOfSales;

    const periodExpenses = expenses.filter(e => inRange(e.date, fromDate, toDate));
    const groups: Record<"administrative", Map<string, { total: number; lines: Expense[] }>> = {
      administrative: new Map(),
    };
    for (const e of periodExpenses) {
      const group = classifyExpenseCategory(e.category);
      const key = e.category?.trim() || "Uncategorised";
      const bucket = groups[group].get(key) || { total: 0, lines: [] };
      bucket.total += e.amount || 0;
      bucket.lines.push(e);
      groups[group].set(key, bucket);
    }

    const administrativeTotal = Array.from(groups.administrative.values()).reduce((s, g) => s + g.total, 0);
    const operatingExpenses = administrativeTotal;

    const operatingIncome = grossIncome - operatingExpenses;
    const profitBeforeTax = operatingIncome;
    const itRate = Math.max(0, incomeTaxRate) / 100;
    const incomeTax = profitBeforeTax > 0 ? profitBeforeTax * itRate : 0;
    const netIncome = profitBeforeTax - incomeTax;

    return {
      grossSalesRaw, salesReturnsRaw, salesTaxExcluded, salesTaxRate, incomeTaxRate,
      salesDiscountAddBack,

      profitBeforeTax, incomeTax,
      grossSales, salesReturns, netSales, costOfSales, grossIncome,
      groups, administrativeTotal, operatingExpenses,
      operatingIncome, netIncome, usedPurchasesFallback, carriedOldBalance,
      salesCount: sales.length, returnsCount: returns.length,
      expenseCount: periodExpenses.length, billCount: periodBills.length,
      grossMargin: netSales !== 0 ? (grossIncome / netSales) * 100 : 0,
      netMargin: netSales !== 0 ? (netIncome / netSales) * 100 : 0,
      opexRatio: netSales !== 0 ? (operatingExpenses / netSales) * 100 : 0,
      hasData: periodInvoices.length > 0 || periodExpenses.length > 0 || periodBills.length > 0,
    };
  }, [invoices, expenses, bills, inventory, getAvgCost, fromDate, toDate, salesTaxRate, incomeTaxRate]);

  useEffect(() => {
    onStats?.({
      netSales: statement.netSales,
      costOfSales: statement.costOfSales,
      grossIncome: statement.grossIncome,
      operatingExpenses: statement.operatingExpenses,
      incomeTax: statement.incomeTax,
      netIncome: statement.netIncome,
    });
  }, [statement, onStats]);

  const pctOf = (v: number) => (statement.netSales !== 0 ? (v / statement.netSales) * 100 : undefined);

  const rows = useMemo<StatementRow[]>(() => {
    const out: StatementRow[] = [];

    out.push({ key: "rev-head", label: "Revenue", indent: 0, heading: true });
    out.push({
      key: "gross-sales",
      label: "Gross sales",
      note: `${statement.salesCount} approved invoice${statement.salesCount === 1 ? "" : "s"}`,
      indent: 1,
      detail: statement.grossSales,
    });
    if (statement.salesDiscountAddBack > 0) {
      out.push({
        key: "disc-addback",
        label: "Customer discounts (booked as expense, not netted here)",
        note: "Included in gross sales; charged under Sales Discount expense",
        indent: 1,
        detail: 0,
      });
    }
    if (statement.salesReturns > 0) {

      out.push({
        key: "returns",
        label: "Less: Sales returns",
        note: `${statement.returnsCount} return document${statement.returnsCount === 1 ? "" : "s"}`,
        indent: 1,
        detail: -(statement.salesTaxExcluded > 0 ? statement.salesReturnsRaw : statement.salesReturns),
      });
    }
    if (statement.salesTaxExcluded > 0) {
      out.push({
        key: "sales-tax",
        label: `Less: Sales tax @ ${statement.salesTaxRate}% (excluded)`,
        note: "Tax portion removed from invoice amounts",
        indent: 1,
        detail: -statement.salesTaxExcluded,
      });
    }
    if (statement.carriedOldBalance > 0) {
      out.push({
        key: "old-balance",
        label: "Carried-forward old balance (not revenue)",
        note: "Receivable only — excluded from sales",
        indent: 1,
        detail: 0,
      });
    }
    out.push({ key: "net-sales", label: "Net sales", indent: 0, total: statement.netSales, bold: true, ruleTotal: true, pct: 100 });

    out.push({ key: "cost-head", label: "Cost of sales", indent: 0, heading: true });
    out.push({
      key: "cos",
      label: statement.usedPurchasesFallback ? "Cost of goods sold (from purchase bills)" : "Cost of goods sold",
      note: statement.usedPurchasesFallback
        ? `${statement.billCount} purchase bill${statement.billCount === 1 ? "" : "s"} in period`
        : "Inventory cost price of items sold",
      indent: 1,
      detail: statement.costOfSales,
    });
    out.push({ key: "total-cos", label: "Total cost of sales", indent: 0, total: statement.costOfSales, ruleTotal: true, pct: pctOf(statement.costOfSales) });
    out.push({
      key: "gross-income",
      label: "Gross income",
      note: `Gross margin ${statement.grossMargin.toFixed(1)}%`,
      indent: 0,
      total: statement.grossIncome,
      bold: true,
      highlight: true,
      ruleTotal: true,
      signed: true,
      pct: pctOf(statement.grossIncome),
    });

    out.push({ key: "opex", label: "Operating expenses", indent: 0, heading: true });

    const section = (
      title: string,
      map: Map<string, { total: number; lines: Expense[] }>,
      total: number,
      totalLabel: string,
      keyPrefix: string
    ) => {
      if (map.size === 0) return;
      if (summaryOnly) {
        out.push({ key: `${keyPrefix}-total`, label: totalLabel, indent: 1, total, pct: pctOf(total) });
        return;
      }
      out.push({ key: `${keyPrefix}-title`, label: title, indent: 1, bold: true });
      const entries = Array.from(map.entries()).sort((a, b) => b[1].total - a[1].total);
      entries.forEach(([category, bucket]) => {
        out.push({
          key: `${keyPrefix}-${category}`,
          label: category,
          note: `${bucket.lines.length} entr${bucket.lines.length === 1 ? "y" : "ies"}`,
          indent: 2,
          detail: bucket.total,
          pct: pctOf(bucket.total),
        });
        if (detailed) {
          bucket.lines
            .slice()
            .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
            .forEach((line, idx) => {
              out.push({
                key: `${keyPrefix}-${category}-${line.id || idx}`,
                label: `${line.date ? `${formatDate(line.date)} — ` : ""}${line.description || "Expense"}`,
                note: line.paymentMethod || undefined,
                indent: 3,
                detail: line.amount,
              });
            });
        }
      });
      out.push({ key: `${keyPrefix}-total`, label: totalLabel, indent: 1, total, bold: true, ruleTotal: true, pct: pctOf(total) });
    };

    section("Operating expenses", statement.groups.administrative, statement.administrativeTotal, "Sub-total", "admin");

    if (statement.groups.administrative.size === 0) {

      out.push({ key: "no-opex", label: "No operating expenses recorded", indent: 1, total: 0 });
    } else {
      out.push({
        key: "opex-total",
        label: "Total operating expenses",
        note: `${statement.expenseCount} expense entr${statement.expenseCount === 1 ? "y" : "ies"}`,
        indent: 0,
        total: statement.operatingExpenses,
        bold: true,
        ruleTotal: true,
        pct: pctOf(statement.operatingExpenses),
      });
    }

    out.push({
      key: "op-income",
      label: "Operating income",
      indent: 0,
      total: statement.operatingIncome,
      bold: true,
      highlight: true,
      ruleTotal: true,
      signed: true,
      pct: pctOf(statement.operatingIncome),
    });
    if (statement.incomeTaxRate > 0) {
      out.push({
        key: "pbt",
        label: "Profit before tax",
        indent: 0,
        total: statement.profitBeforeTax,
        bold: true,
        ruleTotal: true,
        signed: true,
        pct: pctOf(statement.profitBeforeTax),
      });
      out.push({
        key: "income-tax",
        label: `Less: Income tax @ ${statement.incomeTaxRate}%`,
        note: statement.profitBeforeTax > 0 ? "Applied on profit before tax" : "No tax on loss",
        indent: 1,
        detail: -statement.incomeTax,
      });
    }
    out.push({
      key: "net-income",
      label: statement.incomeTaxRate > 0 ? "Profit after tax" : "Profit",
      note: `Net margin ${statement.netMargin.toFixed(1)}%`,
      indent: 0,
      total: statement.netIncome,
      bold: true,
      highlight: true,
      ruleTotal: true,
      doubleRule: true,
      signed: true,
      pct: pctOf(statement.netIncome),
    });
    return out;
  }, [statement, detailed, summaryOnly]);

  const indentPx = [12, 28, 48, 68];
  const fmtPct = (v?: number) => (v === undefined || !isFinite(v) ? "" : `${v.toFixed(1)}%`);

  const cards = [
    { label: "Net sales", value: statement.netSales, sub: `${statement.salesCount} invoices`, color: "#1d4ed8" },
    { label: "Cost of sales", value: statement.costOfSales, sub: `${fmtPct(pctOf(statement.costOfSales))} of net sales`, color: "#b45309" },
    { label: "Gross income", value: statement.grossIncome, sub: `Margin ${statement.grossMargin.toFixed(1)}%`, color: statement.grossIncome >= 0 ? "#15803d" : "#b91c1c" },
    { label: "Operating expenses", value: statement.operatingExpenses, sub: `${fmtPct(statement.opexRatio)} of net sales`, color: "#7c3aed" },
    { label: statement.incomeTaxRate > 0 ? "Profit (after tax)" : "Profit", value: statement.netIncome, sub: `Margin ${statement.netMargin.toFixed(1)}%`, color: statement.netIncome >= 0 ? "#15803d" : "#b91c1c" },
  ];
  if (statement.incomeTaxRate > 0 || statement.salesTaxExcluded > 0) {
    cards.push({
      label: "Tax",
      value: statement.incomeTax + statement.salesTaxExcluded,
      sub: `${statement.salesTaxRate ? `Sales tax ${statement.salesTaxRate}% · ` : ""}${statement.incomeTaxRate ? `Income tax ${statement.incomeTaxRate}%` : ""}`.replace(/ · $/, ""),
      color: "#be123c",
    });
  }

  return (
    <div className="bg-card rounded-lg border overflow-hidden">
      <div id="report-print-table" className={report.code === "121" ? "pl-summary-print" : undefined}>
        <div
          className="text-center py-4 px-4"
          style={{ background: "#1d4ed8", color: "#ffffff" }}
        >
          <h2 className="text-lg font-bold uppercase tracking-wide" style={{ margin: 0 }}>{companyName}</h2>
          <p className="text-sm font-semibold" style={{ margin: "4px 0 0" }}>Income Statement (Profit &amp; Loss)</p>
          <p className="text-xs" style={{ margin: "2px 0 0", opacity: 0.9 }}>{dateRange}</p>
        </div>

        {!statement.hasData ? (
          <p className="text-muted-foreground text-sm text-center py-10">No data available for the selected period.</p>
        ) : (
          <>
            {/* Summary cards */}
            <div
              className="grid grid-cols-2 md:grid-cols-5 gap-3 p-4"
              style={{ display: "grid", gridTemplateColumns: `repeat(${cards.length}, 1fr)`, gap: "10px", padding: "14px" }}
            >
              {cards.map(c => (
                <div
                  key={c.label}
                  style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "8px 10px", background: "#f9fafb" }}
                >
                  <div style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.04em", color: "#6b7280" }}>{c.label}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: c.color, marginTop: 2 }} title={formatCurrency(c.value)}>{formatCompactAmount(c.value)}</div>
                  <div style={{ fontSize: 10, color: "#6b7280", marginTop: 1 }}>{formatCurrency(c.value)}</div>
                  <div
                    style={{ fontSize: 10, color: "#374151", marginTop: 3, fontStyle: "italic", lineHeight: 1.35, textTransform: "capitalize" }}
                  >
                    {amountToWords(c.value)}
                  </div>
                  <div style={{ fontSize: 10, color: "#9ca3af", marginTop: 2 }}>{c.sub}</div>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table data-no-sort className="w-full text-sm" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "#f3f4f6" }}>
                    <th style={{ textAlign: "left", padding: "6px 12px", fontSize: 11, color: "#374151", border: "1px solid #e5e7eb" }}>Description</th>
                    <th style={{ textAlign: "right", padding: "6px 12px", fontSize: 11, color: "#374151", width: 150, border: "1px solid #e5e7eb" }}>Detail</th>
                    <th style={{ textAlign: "right", padding: "6px 12px", fontSize: 11, color: "#374151", width: 160, border: "1px solid #e5e7eb" }}>Amount</th>
                    <th style={{ textAlign: "right", padding: "6px 12px", fontSize: 11, color: "#374151", width: 90, border: "1px solid #e5e7eb" }}>% Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const valueColor = (v?: number) =>
                      row.signed && v !== undefined ? (v >= 0 ? "#15803d" : "#b91c1c") : undefined;
                    return (
                      <tr
                        key={row.key}
                        style={{
                          background: row.heading ? "#eef2ff" : row.highlight ? "#f8fafc" : undefined,
                          borderBottom: "1px solid #f1f5f9",
                        }}
                      >
                        <td
                          style={{
                            padding: "6px 12px",
                            paddingLeft: indentPx[row.indent],
                            fontWeight: row.bold || row.heading ? 700 : 400,
                            textTransform: row.heading ? "uppercase" : undefined,
                            fontSize: row.heading ? 11 : 12,
                            letterSpacing: row.heading ? "0.04em" : undefined,
                            color: row.heading ? "#3730a3" : "#111827",
                          }}
                        >
                          {row.label}
                          {row.note && (
                            <div style={{ fontSize: 10, color: "#9ca3af", fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>
                              {row.note}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "6px 12px", textAlign: "right", fontSize: 12, whiteSpace: "nowrap", borderTop: row.ruleDetail ? "1px solid #9ca3af" : undefined }}>
                          {row.detail !== undefined ? formatCurrency(row.detail) : ""}
                        </td>
                        <td
                          style={{
                            padding: "6px 12px",
                            textAlign: "right",
                            fontSize: row.bold ? 13 : 12,
                            fontWeight: row.bold ? 700 : 400,
                            whiteSpace: "nowrap",
                            color: valueColor(row.total),
                            borderTop: row.ruleTotal ? "1px solid #9ca3af" : undefined,
                            borderBottom: row.doubleRule ? "4px double #111827" : undefined,
                          }}
                        >
                          {row.total !== undefined ? formatCurrency(row.total) : ""}
                        </td>
                        <td style={{ padding: "6px 12px", textAlign: "right", fontSize: 11, color: "#6b7280", whiteSpace: "nowrap" }}>
                          {fmtPct(row.pct)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ padding: "10px 14px", fontSize: 10, color: "#6b7280", borderTop: "1px solid #e5e7eb" }}>
              {statement.salesTaxExcluded > 0 && (
                <div>Sales tax @ {statement.salesTaxRate}% is treated as included in invoice amounts and excluded from revenue.</div>
              )}
              {statement.incomeTaxRate > 0 && (
                <div>Income tax @ {statement.incomeTaxRate}% is applied on profit before tax (no tax charged on a loss).</div>
              )}
              <div>Basis: only approved / paid invoices are counted as sales. Carried-forward old balance lines are treated as receivables, not revenue.</div>
              {statement.usedPurchasesFallback && (
                <div>Cost of sales is based on purchase bills for this period because product cost prices were not available on the sold items.</div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// --- Profit & Loss by Invoice ---
type InvoicePnlRow = {
  id: string;
  date: string;
  number: string;
  documentNumber: string;
  customer: string;
  projectName: string;
  sales: number;
  discount: number;
  cost: number;
  operatingExpense: number;
  profit: number;
  margin: number;
  isReturn: boolean;
};

function computeInvoicePnlRows(
  invoices: Invoice[],
  inventory: InventoryItem[],
  getAvgCost: (item: InventoryItem) => number,
  fromDate: Date | undefined,
  toDate: Date | undefined,
  salesTaxRate: number,
  fifoLayers?: FifoLayers,
): InvoicePnlRow[] {
  const byId = new Map(inventory.map(item => [item.id, item]));
  const byName = new Map(inventory.map(item => [normName(item.name), item]));
  const itemOf = (id?: string, description?: string) =>
    (id ? byId.get(id) : undefined) || (description ? byName.get(normName(description)) : undefined);
  const costOf = (id?: string, description?: string) => {
    const item = itemOf(id, description);
    if (!item) return 0;
    const costPrice = Number(item.costPrice) || 0;
    return costPrice > 0 ? costPrice : getAvgCost(item);
  };

  // FIFO consumption state: each item's layers are cloned once, then sales
  // consume the oldest purchase layer first, in invoice date order.
  const fifoConsumed = new Map<string, FifoLayer[]>();
  const fifoLayersOf = (item: InventoryItem): FifoLayer[] | undefined => {
    if (!fifoLayers) return undefined;
    if (!fifoConsumed.has(item.id)) {
      const src = layersForItem(fifoLayers, item);
      fifoConsumed.set(item.id, src ? src.map(l => ({ ...l })) : []);
    }
    const layers = fifoConsumed.get(item.id);
    return layers && layers.length ? layers : undefined;
  };
  const fifoCost = (item: InventoryItem | undefined, qty: number): number | undefined => {
    if (!item || qty <= 0) return undefined;
    const layers = fifoLayersOf(item);
    if (!layers) return undefined;
    return fifoConsumeCost(layers, qty);
  };

  const lineCost = (line: Invoice["items"][number]) => {
    if (line.adhocLines?.length) {
      return line.adhocLines.reduce((sum, part) => {
        const partQty = (part.qty || 0) * (line.qty || 1);
        const fc = fifoCost(part.itemId ? byId.get(part.itemId) : undefined, partQty);
        return sum + (fc !== undefined ? fc : partQty * costOf(part.itemId));
      }, 0);
    }
    const item = itemOf(line.inventoryItemId, line.description);
    const fc = fifoCost(item, line.qty || 0);
    if (fc !== undefined) return fc;
    return (line.qty || 0) * costOf(line.inventoryItemId, line.description);
  };
  const discountOf = (invoice: Invoice) => (invoice.items || []).reduce(
    (sum, item) => sum + (item.qty || 0) * (item.rate || 0) * ((item.discount || 0) / 100), 0
  ) + (Number(invoice.discount) || 0);
  const taxMultiplier = 1 + Math.max(0, salesTaxRate) / 100;
  const allSales = uniqueInvoicesById(invoices)
    .filter(invoice => countsAsSale(invoice) || invoice.isReturn || invoice.status === "returned")
    .sort((a, b) => (parseDateSafe(a.date)?.getTime() ?? 0) - (parseDateSafe(b.date)?.getTime() ?? 0));
  // Stock sold before the selected period consumed the oldest layers first,
  // so consume those sales before costing the period's invoices (true FIFO).
  if (fifoLayers) {
    allSales
      .filter(invoice => !!fromDate && (parseDateSafe(invoice.date)?.getTime() ?? Infinity) < fromDate.getTime())
      .forEach(invoice => (invoice.items || []).forEach(lineCost));
  }
  const period = allSales.filter(invoice => inRange(invoice.date, fromDate, toDate));
  return period
    .map(invoice => {
      const isReturn = Boolean(invoice.isReturn || invoice.status === "returned");
      const sign = isReturn ? -1 : 1;
       const discount = discountOf(invoice);
       const sales = sign * ((Math.abs(saleAmount(invoice, inventory)) + discount) / taxMultiplier);
       const netDiscount = sign * (discount / taxMultiplier);
       const cost = sign * (invoice.items || []).reduce((sum, line) => sum + Math.abs(lineCost(line)), 0);
       const operatingExpense = sign * (Number(invoice.operatingExpense) || 0);
       const profit = sales - netDiscount - cost - operatingExpense;
       return {
         id: invoice.id,
         date: invoice.date,
         number: invoice.number || "—",
         documentNumber: invoice.documentNumber || "—",
         customer: invoice.customer || "—",
         projectName: invoice.projectName || "",
         sales,
         discount: sign * (discount / taxMultiplier),
         cost,
         operatingExpense,
         profit,
         margin: sales !== 0 ? (profit / Math.abs(sales)) * 100 : 0,
         isReturn,
       };
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

function ProfitLossByInvoice({
  invoices, inventory, getAvgCost, fifoLayers, customers, fromDate, toDate, dateRange, companyName,
  salesTaxRate, search, customer, profitFilter, updateInvoice,
}: {
  invoices: Invoice[];
  customers: Customer[];
  inventory: InventoryItem[];
  getAvgCost: (item: InventoryItem) => number;
  fifoLayers?: FifoLayers;
  fromDate?: Date;
  toDate?: Date;
  dateRange: string;
  companyName: string;
  salesTaxRate: number;
  search: string;
  customer: string;
  profitFilter: string;
  updateInvoice: (invoice: Invoice) => Promise<unknown>;
}) {
  const { formatCurrency, formatDate } = useSettings();
  const matchCustomerTokens = useMemo(() => createCustomerSearch(customers), [customers]);
  const formatWholeCurrency = (amount: number) => formatCurrency(Math.round(amount));
  const [expenseDrafts, setExpenseDrafts] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const saveOperatingExpense = async (row: InvoicePnlRow, value: string) => {
    const invoice = invoices.find(item => item.id === row.id);
    if (!invoice) return;
    const amount = Math.round(Math.max(0, Number(value) || 0));
    setExpenseDrafts(prev => ({ ...prev, [row.id]: String(amount) }));
    try {
      await updateInvoice({ ...invoice, operatingExpense: amount });
      toast.success("Operating expense saved");
    } catch {
      toast.error("Could not save operating expense");
    }
  };

  const inventoryById = useMemo(() => new Map(inventory.map(item => [item.id, item])), [inventory]);

  const rows = useMemo(() => computeInvoicePnlRows(invoices, inventory, getAvgCost, fromDate, toDate, salesTaxRate, fifoLayers)
    .filter(row => {
      const tokens = tokenize(search);
      if (!matchCustomerTokens(tokens, row.number, row.documentNumber, row.customer, row.projectName)) return false;
      if (customer && !matchCustomerTokens(tokenize(customer), row.customer)) return false;
      if (profitFilter === "profit" && row.profit < 0) return false;
      if (profitFilter === "loss" && row.profit >= 0) return false;
      return true;
    }), [invoices, inventory, getAvgCost, fifoLayers, fromDate, toDate, salesTaxRate, matchCustomerTokens, search, customer, profitFilter]);

  const totals = rows.reduce((sum, row) => ({
    sales: sum.sales + row.sales,
    discount: sum.discount + row.discount,
    cost: sum.cost + row.cost,
    operatingExpense: sum.operatingExpense + row.operatingExpense,
    profit: sum.profit + row.profit,
  }), { sales: 0, discount: 0, cost: 0, operatingExpense: 0, profit: 0 });

  return (
    <div className="bg-card rounded-lg border overflow-hidden">
      <div id="report-print-table" className="invoice-pnl-print">
        <div className="border-b px-4 py-4 text-center">
          <h2 className="text-lg font-bold">{companyName}</h2>
          <p className="text-sm font-semibold">Profit &amp; Loss (By Invoice)</p>
          <p className="text-xs text-muted-foreground">{dateRange}{salesTaxRate ? ` · Sales tax ${salesTaxRate}% excluded` : ""}</p>
        </div>
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm text-center py-10">No invoices found for the selected filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table data-no-sort className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Sr #</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Document #</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                  <th className="invoice-project-site text-left px-3 py-2 font-medium text-muted-foreground">Project / Site</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Sales</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Discount</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cost of Sales</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Operating Expense</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Profit / Loss</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <Fragment key={row.id}>
                    <tr className="border-b last:border-0 hover:bg-muted/30 cursor-pointer" onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}>
                      <td className="px-3 py-2 text-muted-foreground">{index + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.date)}</td>
                      <td className="px-3 py-2 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          {expandedId === row.id ? <ChevronDown className="invoice-expand-icon w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="invoice-expand-icon w-3.5 h-3.5 text-muted-foreground" />}
                          <HighlightText text={row.number} query={search} />
                        </span>
                      </td>
                      <td className="px-3 py-2"><HighlightText text={row.documentNumber} query={search} /></td>
                      <td className="px-3 py-2"><HighlightText text={row.customer} query={search || customer} /></td>
                      <td className="invoice-project-site px-3 py-2 text-muted-foreground">{row.projectName || "—"}</td>
                      <td className="px-3 py-2 text-right">{formatWholeCurrency(row.sales)}</td>
                      <td className="px-3 py-2 text-right text-warning">{formatWholeCurrency(row.discount)}</td>
                      <td className="px-3 py-2 text-right">{formatWholeCurrency(row.cost)}</td>
                      <td className="px-3 py-2 text-right" onClick={(event) => event.stopPropagation()}>
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          value={expenseDrafts[row.id] ?? String(Math.round(Math.abs(row.operatingExpense)) || "")}
                          onChange={(event) => setExpenseDrafts(prev => ({ ...prev, [row.id]: event.target.value }))}
                          onBlur={(event) => void saveOperatingExpense(row, event.target.value)}
                          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                          className="h-7 w-28 ml-auto text-right text-xs"
                          aria-label={`Operating expense for invoice ${row.number}`}
                        />
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold ${row.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatWholeCurrency(row.profit)}</td>
                      <td className={`px-3 py-2 text-right ${row.margin >= 0 ? "text-success" : "text-destructive"}`}>{row.margin.toFixed(1)}%</td>
                    </tr>
                    {expandedId === row.id && (
                      <tr className="invoice-detail-row border-b bg-muted/20">
                        <td colSpan={12} className="px-6 py-4">
                          {(() => {
                            const invoice = invoices.find(item => item.id === row.id);
                            const lines = invoice?.items || [];
                            if (lines.length === 0) return <p className="text-xs text-muted-foreground">No items on this invoice.</p>;
                            return (
                              <>
                                <p className="text-xs font-semibold mb-2 text-muted-foreground uppercase tracking-wide">Invoice Items ({lines.length})</p>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs">
                                    <thead>
                                      <tr className="border-b">
                                        <th className="text-left py-1 pr-2">Sr</th>
                                        <th className="text-left py-1 pr-2">Product</th>
                                        <th className="text-right py-1 pr-2">Qty</th>
                                        <th className="text-right py-1 pr-2">Rate</th>
                                        <th className="text-right py-1 pr-2">Discount</th>
                                        <th className="text-right py-1">Amount</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {lines.map((line, lineIndex) => (
                                        <Fragment key={lineIndex}>
                                          <tr className="border-b last:border-0">
                                            <td className="py-1 pr-2 text-muted-foreground">{lineIndex + 1}</td>
                                            <td className="py-1 pr-2 font-medium">{line.bundleTitle ? `${line.bundleTitle} (Bundle)` : line.description}</td>
                                            <td className="py-1 pr-2 text-right">{line.qty}</td>
                                            <td className="py-1 pr-2 text-right">{formatWholeCurrency(line.rate)}</td>
                                            <td className="py-1 pr-2 text-right text-warning">{line.discount ? `${line.discount}%` : "—"}</td>
                                            <td className="py-1 text-right">{formatWholeCurrency(line.amount ?? (line.qty || 0) * (line.rate || 0))}</td>
                                          </tr>
                                          {line.adhocLines?.map((part, partIndex) => {
                                            const partItem = inventoryById.get(part.itemId);
                                            return (
                                              <tr key={`${lineIndex}-${partIndex}`} className="border-b last:border-0 text-muted-foreground">
                                                <td className="py-0.5 pr-2"></td>
                                                <td className="py-0.5 pr-2 pl-4">↳ {partItem?.name || "Item"}</td>
                                                <td className="py-0.5 pr-2 text-right">{part.qty}</td>
                                                <td className="py-0.5 pr-2 text-right">{formatWholeCurrency(part.rate)}</td>
                                                <td className="py-0.5 pr-2 text-right">—</td>
                                                <td className="py-0.5 text-right">{formatWholeCurrency((part.qty || 0) * (part.rate || 0))}</td>
                                              </tr>
                                            );
                                          })}
                                        </Fragment>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </>
                            );
                          })()}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="invoice-screen-total-row border-t-2 bg-muted/40 font-bold">
                  <td className="px-3 py-2" colSpan={6}>Total ({rows.length} invoices)</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.sales)}</td>
                  <td className="px-3 py-2 text-right text-warning">{formatWholeCurrency(totals.discount)}</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.cost)}</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.operatingExpense)}</td>
                  <td className={`px-3 py-2 text-right ${totals.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatWholeCurrency(totals.profit)}</td>
                  <td className="px-3 py-2 text-right">{totals.sales !== 0 ? `${((totals.profit / Math.abs(totals.sales)) * 100).toFixed(1)}%` : "0.0%"}</td>
                </tr>
                <tr className="invoice-print-total-row hidden border-t-2 bg-muted/40 font-bold">
                  <td className="px-3 py-2" colSpan={5}>Total ({rows.length} invoices)</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.sales)}</td>
                  <td className="px-3 py-2 text-right text-warning">{formatWholeCurrency(totals.discount)}</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.cost)}</td>
                  <td className="px-3 py-2 text-right">{formatWholeCurrency(totals.operatingExpense)}</td>
                  <td className={`px-3 py-2 text-right ${totals.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatWholeCurrency(totals.profit)}</td>
                  <td className="px-3 py-2 text-right">{totals.sales !== 0 ? `${((totals.profit / Math.abs(totals.sales)) * 100).toFixed(1)}%` : "0.0%"}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ProfitLossByProject({
  invoices, inventory, getAvgCost, fifoLayers, customers, fromDate, toDate, dateRange, companyName,
  salesTaxRate, search, customer, profitFilter, updateInvoice,
}: {
  invoices: Invoice[];
  customers: Customer[];
  inventory: InventoryItem[];
  getAvgCost: (item: InventoryItem) => number;
  fifoLayers?: FifoLayers;
  fromDate?: Date;
  toDate?: Date;
  dateRange: string;
  companyName: string;
  salesTaxRate: number;
  search: string;
  customer: string;
  profitFilter: string;
  updateInvoice: (invoice: Invoice) => Promise<unknown>;
}) {
  const { formatCurrency, formatDate } = useSettings();
  const matchCustomerTokens = useMemo(() => createCustomerSearch(customers), [customers]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [expenseDrafts, setExpenseDrafts] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<"profit-desc" | "profit-asc" | "name">("profit-desc");

  const rows = useMemo(() => {
    const invoiceRows = computeInvoicePnlRows(invoices, inventory, getAvgCost, fromDate, toDate, salesTaxRate, fifoLayers);
    const map = new Map<string, { key: string; project: string; customers: string[]; count: number; sales: number; discount: number; cost: number; expenseTotal: number; profit: number; margin: number; invRows: InvoicePnlRow[] }>();
    invoiceRows.forEach(row => {
      const key = normName(row.projectName) || "__none__";
      const project = map.get(key) || { key, project: row.projectName || "— No Project —", customers: [], count: 0, sales: 0, discount: 0, cost: 0, expenseTotal: 0, profit: 0, margin: 0, invRows: [] };
      project.count += 1;
      project.sales += row.sales;
      project.discount += row.discount;
      project.cost += row.cost;
      project.expenseTotal += row.operatingExpense;
      if (row.customer !== "—" && !project.customers.includes(row.customer)) project.customers.push(row.customer);
      project.invRows.push(row);
      map.set(key, project);
    });
    const tokens = tokenize(search);
    const filtered = Array.from(map.values()).map(project => {
      const profit = project.sales - project.cost - project.expenseTotal;
      return { ...project, profit, margin: project.sales ? (profit / Math.abs(project.sales)) * 100 : 0 };
    }).filter(project => {
      if (tokens.length && !matchCustomerTokens(tokens, project.project, ...project.customers)) return false;
      if (customer && !project.customers.some(name => matchCustomerTokens(tokenize(customer), name))) return false;
      if (profitFilter === "profit" && project.profit < 0) return false;
      if (profitFilter === "loss" && project.profit >= 0) return false;
      return true;
    });
    if (sort === "profit-desc") filtered.sort((a, b) => b.profit - a.profit);
    else if (sort === "profit-asc") filtered.sort((a, b) => a.profit - b.profit);
    else filtered.sort((a, b) => a.project.localeCompare(b.project));
    return filtered;
  }, [invoices, inventory, getAvgCost, fifoLayers, fromDate, toDate, salesTaxRate, matchCustomerTokens, search, customer, profitFilter, sort]);

  const totals = rows.reduce((sum, row) => ({
    count: sum.count + row.count, sales: sum.sales + row.sales, discount: sum.discount + row.discount,
    cost: sum.cost + row.cost, expenseTotal: sum.expenseTotal + row.expenseTotal, profit: sum.profit + row.profit,
  }), { count: 0, sales: 0, discount: 0, cost: 0, expenseTotal: 0, profit: 0 });

  const saveOperatingExpense = async (invoiceId: string, value: string) => {
    const invoice = invoices.find(item => item.id === invoiceId);
    if (!invoice) return;
    const amount = Math.max(0, Number(value) || 0);
    setExpenseDrafts(prev => ({ ...prev, [invoiceId]: String(amount) }));
    try {
      await updateInvoice({ ...invoice, operatingExpense: amount });
      toast.success("Operating expense saved");
    } catch {
      toast.error("Could not save operating expense");
    }
  };

  return (
    <div className="bg-card rounded-lg border overflow-hidden">
      <div id="report-print-table">
        <div className="border-b px-4 py-4 text-center relative">
          <h2 className="text-lg font-bold">{companyName}</h2>
          <p className="text-sm font-semibold">Profit &amp; Loss (By Project / Site)</p>
          <p className="text-xs text-muted-foreground">{dateRange}{salesTaxRate ? ` · Sales tax ${salesTaxRate}% excluded` : ""} · Net Profit = Sales − Material Cost − Operating Expense</p>
          <div className="absolute right-4 top-4 print:hidden">
            <Select value={sort} onValueChange={value => setSort(value as typeof sort)}>
              <SelectTrigger className="h-8 text-xs w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="profit-desc">Profit: high to low</SelectItem>
                <SelectItem value="profit-asc">Loss first</SelectItem>
                <SelectItem value="name">Project name</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {rows.length === 0 ? <p className="text-muted-foreground text-sm text-center py-10">No projects found for the selected filters.</p> : (
          <div className="overflow-x-auto">
            <table data-no-sort className="w-full text-sm">
              <thead><tr className="border-b bg-muted/50">
                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Sr #</th>
                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Project / Site</th>
                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                <th className="text-center px-3 py-2 font-medium text-muted-foreground">Invoices</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Sales</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Discount</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Material Cost</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Operating Expense</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Net Profit / Loss</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Margin</th>
              </tr></thead>
              <tbody>{rows.map((row, index) => <Fragment key={row.key}>
                <tr className="border-b last:border-0 hover:bg-muted/30 cursor-pointer" onClick={() => setExpanded(expanded === row.key ? null : row.key)}>
                  <td className="px-3 py-2 text-muted-foreground">{index + 1}</td>
                  <td className="px-3 py-2 font-medium"><span className="inline-flex items-center gap-1.5">{expanded === row.key ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}<HighlightText text={row.project} query={search} /></span></td>
                  <td className="px-3 py-2 text-muted-foreground text-xs">{row.customers.join(", ") || "—"}</td>
                  <td className="px-3 py-2 text-center">{row.count}</td>
                  <td className="px-3 py-2 text-right">{formatCurrency(row.sales)}</td>
                  <td className="px-3 py-2 text-right text-warning">{formatCurrency(row.discount)}</td>
                  <td className="px-3 py-2 text-right">{formatCurrency(row.cost)}</td>
                  <td className="px-3 py-2 text-right text-accent">{formatCurrency(row.expenseTotal)}</td>
                  <td className={`px-3 py-2 text-right font-semibold ${row.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(row.profit)}</td>
                  <td className={`px-3 py-2 text-right ${row.margin >= 0 ? "text-success" : "text-destructive"}`}>{row.margin.toFixed(1)}%</td>
                </tr>
                {expanded === row.key && <tr className="border-b bg-muted/20"><td colSpan={10} className="px-6 py-4">
                  <p className="text-xs font-semibold mb-2 text-muted-foreground uppercase tracking-wide">Invoices ({row.invRows.length})</p>
                  <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="border-b">
                    <th className="text-left py-1 pr-2">Date</th><th className="text-left py-1 pr-2">Invoice #</th><th className="text-left py-1 pr-2">Customer</th><th className="text-right py-1 pr-2">Sales</th><th className="text-right py-1 pr-2">Cost</th><th className="text-right py-1 pr-2">Operating Expense</th><th className="text-right py-1">Profit</th>
                  </tr></thead><tbody>{row.invRows.map(invoice => <tr key={invoice.id} className="border-b last:border-0">
                    <td className="py-1 pr-2 whitespace-nowrap">{formatDate(invoice.date)}</td><td className="py-1 pr-2 font-medium">{invoice.number}</td><td className="py-1 pr-2">{invoice.customer}</td><td className="py-1 pr-2 text-right">{formatCurrency(invoice.sales)}</td><td className="py-1 pr-2 text-right">{formatCurrency(invoice.cost)}</td>
                    <td className="py-1 pr-2 text-right" onClick={event => event.stopPropagation()}><Input type="number" min={0} step={0.01} value={expenseDrafts[invoice.id] ?? String(Math.abs(invoice.operatingExpense) || "")} onChange={event => setExpenseDrafts(prev => ({ ...prev, [invoice.id]: event.target.value }))} onBlur={event => void saveOperatingExpense(invoice.id, event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} className="h-7 w-24 ml-auto text-right text-xs" aria-label={`Operating expense for invoice ${invoice.number}`} /></td>
                    <td className={`py-1 text-right font-medium ${invoice.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(invoice.profit)}</td>
                  </tr>)}</tbody></table></div>
                </td></tr>}
              </Fragment>)}</tbody>
              <tfoot><tr className="border-t-2 bg-muted/40 font-bold"><td className="px-3 py-2" colSpan={3}>Total ({rows.length} projects)</td><td className="px-3 py-2 text-center">{totals.count}</td><td className="px-3 py-2 text-right">{formatCurrency(totals.sales)}</td><td className="px-3 py-2 text-right text-warning">{formatCurrency(totals.discount)}</td><td className="px-3 py-2 text-right">{formatCurrency(totals.cost)}</td><td className="px-3 py-2 text-right text-accent">{formatCurrency(totals.expenseTotal)}</td><td className={`px-3 py-2 text-right ${totals.profit >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(totals.profit)}</td><td className="px-3 py-2 text-right">{totals.sales ? `${((totals.profit / Math.abs(totals.sales)) * 100).toFixed(1)}%` : "0.0%"}</td></tr></tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// --- Site / Installation Voucher Statement ---
function SiteVoucherStatement({
  invoices, inventory, getAvgCost, fifoLayers, customers, fromDate, toDate, companyName, salesTaxRate, search, customer, updateInvoice,
}: {
  invoices: Invoice[];
  customers: Customer[];
  inventory: InventoryItem[];
  getAvgCost: (item: InventoryItem) => number;
  fifoLayers?: FifoLayers;
  fromDate?: Date;
  toDate?: Date;
  companyName: string;
  salesTaxRate: number;
  search: string;
  customer: string;
  updateInvoice: (invoice: Invoice) => Promise<unknown>;
}) {
  const { formatCurrency, formatDate } = useSettings();
  const matchCustomerTokens = useMemo(() => createCustomerSearch(customers), [customers]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => computeInvoicePnlRows(invoices, inventory, getAvgCost, fromDate, toDate, salesTaxRate, fifoLayers)
    .filter(row => {
      const tokens = tokenize(search);
      if (!matchCustomerTokens(tokens, row.number, row.documentNumber, row.customer, row.projectName)) return false;
      if (customer && !matchCustomerTokens(tokenize(customer), row.customer)) return false;
      return true;
    }), [invoices, inventory, getAvgCost, fifoLayers, fromDate, toDate, salesTaxRate, matchCustomerTokens, search, customer]);

  const activeId = selectedId && rows.some(r => r.id === selectedId) ? selectedId : (rows[0]?.id || "");
  const row = rows.find(r => r.id === activeId);
  const invoice = invoices.find(i => i.id === activeId);

  useEffect(() => {
    const saved = (invoice?.projectMeta || {}) as Record<string, unknown>;
    // Prefill installation fee / civil work from invoice lines that were already entered on the invoice.
    const lineTotal = (pattern: RegExp) => (invoice?.items || []).reduce((sum, line) => {
      const text = `${line.description || ""} ${line.bundleTitle || ""}`;
      return pattern.test(text) ? sum + Math.abs((line.qty || 0) * (line.rate || 0) || (line.amount || 0)) : sum;
    }, 0);
    const fromInvoice = {
      installationFee: lineTotal(/install|fitting|commission/i),
      civilWork: lineTotal(/civil/i),
      transportation: lineTotal(/transport|freight|delivery/i),
      fuel: lineTotal(/fuel|petrol|diesel/i),
      labourPayroll: lineTotal(/labour|labor|payroll|wage/i),
      foodOther: lineTotal(/food|meal|refresh/i),
    };
    const prefilled = (key: keyof typeof fromInvoice) => {
      const savedVal = Number(saved[key]);
      if (saved[key] !== undefined && saved[key] !== null && String(saved[key]) !== "") return String(saved[key]);
      return fromInvoice[key] > 0 ? String(fromInvoice[key]) : "";
    };
    setMeta({
      siteRefId: String(saved.siteRefId ?? ""),
      completionDate: String(saved.completionDate ?? ""),
      leadTechnician: String(saved.leadTechnician ?? ""),
      labourPersons: String(saved.labourPersons ?? ""),
      projectTiming: String(saved.projectTiming ?? ""),
      categorySite: String(saved.categorySite ?? ""),
      projectLocation: String(saved.projectLocation ?? ""),
      installationFee: prefilled("installationFee"),
      civilWork: prefilled("civilWork"),
      transportation: prefilled("transportation"),
      fuel: prefilled("fuel"),
      labourPayroll: prefilled("labourPayroll"),
      foodOther: prefilled("foodOther"),
    });
  }, [activeId, invoice]);

  const num = (key: string) => Math.max(0, Number(meta[key]) || 0);
  const set = (key: string, value: string) => setMeta(prev => ({ ...prev, [key]: value }));

  const gross = (row?.sales || 0) + (row?.discount || 0);
  const discount = row?.discount || 0;
  const installationFee = num("installationFee");
  const netRevenue = gross - discount;
  const productSelling = netRevenue - installationFee;
  const materialCost = row?.cost || 0;
  const manualExpenses = num("civilWork") + num("transportation") + num("fuel") + num("labourPayroll") + num("foodOther");
  const totalExpenses = materialCost + manualExpenses;
  const netProfit = netRevenue - totalExpenses;
  const margin = netRevenue ? (netProfit / Math.abs(netRevenue)) * 100 : 0;

  const save = async () => {
    if (!invoice) return;
    setSaving(true);
    try {
      await updateInvoice({
        ...invoice,
        operatingExpense: manualExpenses,
        projectMeta: {
          siteRefId: meta.siteRefId, completionDate: meta.completionDate, leadTechnician: meta.leadTechnician,
          labourPersons: meta.labourPersons, projectTiming: meta.projectTiming, categorySite: meta.categorySite,
          projectLocation: meta.projectLocation, installationFee: num("installationFee"), civilWork: num("civilWork"),
          transportation: num("transportation"), fuel: num("fuel"), labourPayroll: num("labourPayroll"),
          foodOther: num("foodOther"),
        },
      });
      toast.success("Site statement saved");
    } catch {
      toast.error("Could not save site statement");
    } finally {
      setSaving(false);
    }
  };

  const expenseSlices = [
    { name: "Materials", value: materialCost, color: "hsl(var(--foreground))" },
    { name: "Civil", value: num("civilWork"), color: "hsl(var(--primary))" },
    { name: "Freight", value: num("transportation"), color: "hsl(var(--warning))" },
    { name: "Fuel", value: num("fuel"), color: "hsl(var(--success))" },
    { name: "Labour", value: num("labourPayroll"), color: "hsl(var(--accent))" },
    { name: "Misc", value: num("foodOther"), color: "hsl(var(--destructive))" },
  ].filter(slice => slice.value > 0);

  const field = (label: string, key: string, placeholder?: string) => (
    <div className="min-w-0 border-b border-border/70 pb-1">
      <p className="text-[9px] font-bold uppercase text-primary">{label}</p>
      <Input value={meta[key] ?? ""} onChange={e => set(key, e.target.value)} placeholder={placeholder}
        className="h-7 text-sm font-semibold border-0 rounded-none px-0 shadow-none focus-visible:ring-0 print:border-0" />
    </div>
  );

  const moneyRow = (label: string, value: number, key?: string) => (
    <tr className="border-b border-border/70 last:border-0">
      <td className="py-2 px-3 text-foreground/90">{label}</td>
      <td className="py-2 px-3 text-right font-semibold tabular-nums w-52">
        {key ? (
          <Input type="number" min={0} step={0.01} value={meta[key] ?? ""} onChange={e => set(key, e.target.value)}
            placeholder="0" className="h-7 text-right text-sm font-semibold ml-auto w-40 bg-primary/5 border-primary/20 focus-visible:ring-primary/30 print:border-0 print:bg-transparent" />
        ) : formatCurrency(value)}
      </td>
    </tr>
  );

  if (rows.length === 0) {
    return <div className="bg-card rounded-lg border p-10 text-center text-sm text-muted-foreground">No invoices found for the selected filters.</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Select value={activeId} onValueChange={setSelectedId}>
          <SelectTrigger className="h-9 text-xs w-full sm:w-96"><SelectValue placeholder="Select project / invoice" /></SelectTrigger>
          <SelectContent>
            {rows.map(r => (
              <SelectItem key={r.id} value={r.id}>
                {r.number} · {r.projectName || r.customer} · {formatDate(r.date)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save statement"}</Button>
      </div>

      <div id="report-print-table" className="site-statement-print relative overflow-hidden bg-card border border-border shadow-elevated p-5 md:p-8 space-y-6 print:shadow-none print:border-0 print:p-0">
        <div className="statement-accent absolute inset-x-0 top-0 h-1 bg-primary" />

        <div className="statement-header flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between border-b-2 border-primary/15 pb-5 pt-1">
          <div>
            <p className="statement-report-code text-[10px] font-bold uppercase text-primary">Report 130</p>
            <h2 className="text-2xl font-extrabold uppercase">{companyName}</h2>
            <p className="statement-subtitle text-[10px] font-semibold uppercase text-muted-foreground">System Installation, Commissioning &amp; Audit Statement</p>
          </div>
          <div className="sm:text-right">
            <Badge className="statement-badge rounded-sm px-3 py-1 text-[9px] uppercase">Official Voucher</Badge>
            <p className="statement-ref mt-2 text-xs font-semibold tabular-nums text-muted-foreground">Ref: {meta.siteRefId || row?.number || "—"}</p>
            <p className="statement-date text-[10px] text-muted-foreground">Invoice date: {formatDate(row?.date)}</p>
          </div>
        </div>

        <div className="statement-section">
          <p className="statement-section-title text-[11px] font-extrabold uppercase bg-primary/10 text-primary px-3 py-2 border-l-4 border-primary">1. Client &amp; Site Overview</p>
          <div className="statement-site-grid grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4 px-3 pt-4">
            {field("Site Reference ID", "siteRefId", "SITE-01")}
            <div className="border-b border-border/70 pb-1">
              <p className="text-[9px] font-bold uppercase text-primary">Invoice Number</p>
              <p className="text-sm font-semibold py-1">{row?.number || "—"}</p>
            </div>
            <div className="border-b border-border/70 pb-1">
              <p className="text-[9px] font-bold uppercase text-primary">Customer Name</p>
              <p className="text-sm font-semibold py-1">{row?.customer || "—"}</p>
            </div>
            {field("Completion Date", "completionDate", "28-08-2026")}
            {field("Lead Technician", "leadTechnician", "Name")}
            {field("Labour Persons", "labourPersons", "2")}
            {field("Project Timing", "projectTiming", "3 Day (12 hour)")}
            {field("Category / Site", "categorySite", "Installation")}
            {field("Project Location / Area", "projectLocation", "Area")}
            <div className="border-b border-border/70 pb-1">
              <p className="text-[9px] font-bold uppercase text-primary">Project / Site</p>
              <p className="text-sm font-semibold py-1">{row?.projectName || "—"}</p>
            </div>
          </div>
        </div>

        <div className="statement-section">
          <p className="statement-section-title text-[11px] font-extrabold uppercase bg-primary/10 text-primary px-3 py-2 border-l-4 border-primary">2. Revenue &amp; Invoicing Breakdown</p>
          <table className="statement-table w-full text-sm mt-3 border-t-2 border-primary">
            <thead><tr className="bg-primary text-primary-foreground"><th className="text-left px-3 py-2 font-semibold">Revenue Description</th><th className="text-right px-3 py-2 font-semibold">Amount (PKR)</th></tr></thead>
            <tbody>
              {moneyRow("1. Gross Invoiced Amount Total (Customer Invoicing)", gross)}
              {moneyRow("2. Discount Allowed to Client (-)", discount)}
              {moneyRow("3. Product Selling Amount (Just Materials Revenue)", productSelling)}
              {moneyRow("4. Installation & Services Fee", installationFee, "installationFee")}
              <tr className="statement-total bg-primary/10 font-extrabold"><td className="py-2.5 px-3">NET REALIZED REVENUE</td><td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(netRevenue)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="statement-section">
          <p className="statement-section-title text-[11px] font-extrabold uppercase bg-primary/10 text-primary px-3 py-2 border-l-4 border-primary">3. Project Expenses (Cost of Project)</p>
          <table className="statement-table w-full text-sm mt-3 border-t-2 border-primary">
            <thead><tr className="bg-primary text-primary-foreground"><th className="text-left px-3 py-2 font-semibold">Expense Description</th><th className="text-right px-3 py-2 font-semibold">Amount (PKR)</th></tr></thead>
            <tbody>
              {moneyRow("1. Material & Product Purchase Cost", materialCost)}
              {moneyRow("2. Civil Work", 0, "civilWork")}
              {moneyRow("3. Transportation & Freight Cost", 0, "transportation")}
              {moneyRow("4. Motorcycle & Fuel Expense", 0, "fuel")}
              {moneyRow("5. Labour Payroll Expense", 0, "labourPayroll")}
              {moneyRow("6. Food & Other Expenses", 0, "foodOther")}
              <tr className="statement-total bg-primary/10 font-extrabold"><td className="py-2.5 px-3">TOTAL PROJECT EXPENSES</td><td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(totalExpenses)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="statement-summary grid grid-cols-1 md:grid-cols-3 border border-border md:divide-x divide-y md:divide-y-0">
          <div className="p-5 text-center bg-muted/20">
            <p className="statement-summary-label text-[9px] font-bold uppercase text-primary">Net Revenue</p>
            <p className="statement-summary-value text-xl font-extrabold tabular-nums">{formatCurrency(netRevenue)}</p>
          </div>
          <div className="p-5 text-center bg-muted/20">
            <p className="statement-summary-label text-[9px] font-bold uppercase text-primary">Total Expenses</p>
            <p className="statement-summary-value text-xl font-extrabold tabular-nums">{formatCurrency(totalExpenses)}</p>
          </div>
          <div className={`p-5 text-center border-t-4 md:border-t-0 md:border-b-4 ${netProfit >= 0 ? "border-success bg-success/5" : "border-destructive bg-destructive/5"}`}>
            <p className="statement-summary-label text-[9px] font-bold uppercase text-primary">Net Profit / Loss &amp; Margin</p>
            <p className={`statement-summary-value text-xl font-extrabold tabular-nums ${netProfit >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(netProfit)}</p>
            <p className="statement-summary-note text-xs font-semibold text-muted-foreground">{margin.toFixed(2)}% {netProfit >= 0 ? "Profit" : "Loss"} Margin</p>
          </div>
        </div>

        <div className="statement-charts grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="statement-chart border border-border p-3">
            <p className="statement-chart-title text-[10px] font-extrabold uppercase text-center text-primary mb-2">Revenue vs Expense vs Net Profit</p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={[{ name: "Revenue", value: netRevenue }, { name: "Expenses", value: totalExpenses }, { name: "Profit", value: netProfit }]}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={11} />
                <YAxis fontSize={10} tickFormatter={v => formatCompactAmount(Number(v))} />
                <Tooltip formatter={(v: number) => formatCurrency(Number(v))} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {[netRevenue, totalExpenses, netProfit].map((v, i) => (
                    <Cell key={i} fill={i === 0 ? "hsl(var(--primary))" : i === 1 ? "hsl(var(--warning))" : (netProfit >= 0 ? "hsl(var(--success))" : "hsl(var(--destructive))")} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="statement-chart border border-border p-3">
            <p className="statement-chart-title text-[10px] font-extrabold uppercase text-center text-primary mb-2">Expense Distribution</p>
            {expenseSlices.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-16">No expenses entered yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={expenseSlices} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                    {expenseSlices.map(slice => <Cell key={slice.name} fill={slice.color} />)}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(Number(v))} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="statement-signatures grid grid-cols-1 md:grid-cols-2 gap-12 pt-7 print:pt-10">
          <div>
            <div className="statement-signature-line h-8 border-b border-border" />
            <div className="statement-signature-label flex justify-between pt-2 text-[9px] font-bold uppercase text-muted-foreground"><span>Authorized Preparer</span><span>Date</span></div>
          </div>
          <div>
            <div className="statement-signature-line h-8 border-b border-border" />
            <div className="statement-signature-label flex justify-between pt-2 text-[9px] font-bold uppercase text-muted-foreground"><span>Site Supervisor Approval</span><span>Date</span></div>
          </div>
        </div>

        <div className="statement-footer flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-t pt-3 text-[9px] uppercase text-muted-foreground">
          <span>Official project profitability statement</span>
          <span>Document: {row?.number || "—"} · Generated {formatDate(new Date())}</span>
        </div>
      </div>
    </div>
  );
}


// --- Report Detail ---
function ReportDetail({ report, onBack, monthlySales, kpiData, expenseBreakdown, inventory, assets, invoices, expenses, bills, customers, receipts, salesOrders, purchaseOrders, purchasePayments, stockAdjustments, accounts, ledger, updateInvoice }: {
  report: Report; onBack: () => void;
  monthlySales: MonthlyReportRow[];
  kpiData: { totalSales: number; totalExpenses: number; netProfit: number; outstandingReceivables: number; outstandingPayables: number; bankBalance: number };
  expenseBreakdown: { name: string; value: number; color: string }[];
  inventory: InventoryItem[];
  assets: CompanyAsset[];
  invoices: Invoice[];
  expenses: Expense[];
  bills: Bill[];
  customers: Customer[];
  receipts: Receipt[];
  salesOrders: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  purchasePayments: PurchasePayment[];
  stockAdjustments: StockAdjustment[];
  accounts: Account[];
  ledger: LedgerEntry[];
  updateInvoice: (invoice: Invoice) => Promise<unknown>;
}) {
  const salesDetailData = useCustomerSalesDetailData(report.code === "030");
  const salesDetailUnavailable = report.code === "030" && (!salesDetailData.data || salesDetailData.isFetching || !!salesDetailData.error);
  const { formatCurrency, settings, formatDate } = useSettings();
  const companyName = settings?.companyName || "K&S Solar Energy";
  const matchCustomerTokens = useMemo(() => createCustomerSearch(customers), [customers]);
  const [fromDate, setFromDate] = useState<Date | undefined>(undefined);
  const [toDate, setToDate] = useState<Date | undefined>(undefined);
  const [productSearch, setProductSearch] = useState("");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [discountSearch, setDiscountSearch] = useState("");
  const [discountOnly, setDiscountOnly] = useState("with");
  const [discountCustomer, setDiscountCustomer] = useState("all");
  const [nominalSearch, setNominalSearch] = useState("");
  const [nominalAccountFilter, setNominalAccountFilter] = useState("all");
  const [nominalPayMethod, setNominalPayMethod] = useState("all");
  const [nominalCategory, setNominalCategory] = useState("all");
  const [nominalView, setNominalView] = useState<"summary" | "detail">("summary");
  const [receiptSearch, setReceiptSearch] = useState("");
  const [txnSearch, setTxnSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedProductKey, setSelectedProductKey] = useState<string>("all");
  const [productTypeFilter, setProductTypeFilter] = useState<string>("all");
  const [multiSelectedKeys, setMultiSelectedKeys] = useState<string[]>([]);
  const [viewMultiSelected, setViewMultiSelected] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const [salesTaxRate, setSalesTaxRate] = useState("");
  const [incomeTaxRate, setIncomeTaxRate] = useState("");
  const [plView, setPlView] = useState<"summary" | "invoice">("summary");
  const [pl130View, setPl130View] = useState<"project" | "invoice" | "voucher">("project");
  const [plInvoiceSearch, setPlInvoiceSearch] = useState("");
  const [plCustomerFilter, setPlCustomerFilter] = useState("");
  const [plProfitFilter, setPlProfitFilter] = useState("all");
  const [stockCategoryFilter, setStockCategoryFilter] = useState<string>("all");
  const [swSearch, setSwSearch] = useState("");
  const [swType, setSwType] = useState<"all" | "washing" | "complaint">("all");
  const [outstandingView, setOutstandingView] = useState<"receivable" | "advance" | "payable" | null>(null);
  const { data: solarWashing } = useSolarWashingCloud();
  
  const toggleMultiSelected = (key: string) =>
    setMultiSelectedKeys(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);

  const [plStats, setPlStats] = useState<{ netSales: number; costOfSales: number; grossIncome: number; operatingExpenses: number; incomeTax: number; netIncome: number } | null>(null);

  const dateRange = useMemo(() => {
    if (fromDate && toDate) return `${formatDate(fromDate)} - ${formatDate(toDate)}`;
    if (fromDate) return `From ${formatDate(fromDate)}`;
    if (toDate) return `To ${formatDate(toDate)}`;
    return "All Time";
  }, [fromDate, toDate, formatDate]);

  const filteredData = useMemo(() => {
    return monthlySales.filter(m => inRange(m.monthStart, fromDate, toDate));
  }, [fromDate, toDate, monthlySales]);

  // Inventory-specific data tables
  const inventoryTableData = useMemo(() => {
    let data: InventoryItem[] | null = null;
    if (report.code === "078") data = inventory; // Products List
    else if (report.code === "080") data = inventory; // Stock Quantity
    else if (report.code === "082") data = inventory.filter(i => i.qty <= 0); // Out of Stock includes oversold items
    else if (report.code === "083") data = inventory.filter(i => i.qty > 0 && i.qty <= i.reorderLevel); // Low Stock
    else if (report.code === "148" || report.code === "149") data = inventory;

    if (data) {
      const tokens = tokenize(stockSearch);
      data = data.filter(i => {
        if (stockCategoryFilter !== "all" && i.category !== stockCategoryFilter) return false;
        return matchesTokens(tokens, i.name, i.sku, i.model, i.category, i.uniqueCode, i.unit);
      });

      if (report.code === "148" || report.code === "149") {
        // Deduplicate: merge rows that represent the same product.
        const groups = new Map<string, InventoryItem[]>();
        for (const it of data) {
          const key = stockProductKey(it);
          const list = groups.get(key) || [];
          list.push(it);
          groups.set(key, list);
        }
        data = Array.from(groups.values()).map(list => {
          if (list.length === 1) return list[0];
          const totalQty = list.reduce((s, x) => s + (x.qty || 0), 0);
          const totalValue = list.reduce((s, x) => s + (x.qty || 0) * (x.costPrice || 0), 0);
          const avgCost = totalQty !== 0 ? totalValue / totalQty : Math.max(...list.map(x => x.costPrice || 0));
          const salePrice = Math.max(...list.map(x => x.salePrice || 0));
          const base = list.find(x => x.model) || list.find(x => x.category) || list[0];
          return {
            ...base,
            qty: totalQty,
            costPrice: avgCost,
            salePrice,
            model: list.find(x => x.model)?.model || base.model,
            category: list.find(x => x.category)?.category || base.category,
          } as InventoryItem;
        });
      }
    }
    return data;
  }, [report.code, inventory, stockSearch, stockCategoryFilter, discountSearch, discountCustomer, discountOnly, nominalSearch, nominalAccountFilter, nominalPayMethod, nominalView, plView, plInvoiceSearch, plCustomerFilter, plProfitFilter]);

  // Weighted average purchase cost per inventory item, computed from PO history.
  // Keyed by both inventory item id and by SKU/uniqueCode/name so merged rows still match.
  const poAvgCostMap = useMemo(() => {
    const totals = new Map<string, { qty: number; value: number }>();
    const bump = (key: string, qty: number, rate: number) => {
      if (!key || qty <= 0) return;
      const t = totals.get(key) || { qty: 0, value: 0 };
      t.qty += qty;
      t.value += qty * rate;
      totals.set(key, t);
    };
    for (const po of purchaseOrders) {
      for (const it of po.items || []) {
        const qty = it.qty || 0;
        const rate = it.rate || 0;
        if (qty <= 0 || rate <= 0) continue;
        if (it.inventoryItemId) bump(`id:${it.inventoryItemId}`, qty, rate);
        // Also index by product identity for cases where inventoryItemId isn't set
        const inv = inventory.find(i => i.id === it.inventoryItemId);
        const identity = inv
          ? (inv.uniqueCode || inv.sku || inv.name)
          : (it.description || "");
        const key = identity.trim().toLowerCase();
        if (key) bump(`k:${key}`, qty, rate);
      }
    }
    return totals;
  }, [purchaseOrders, inventory]);

  // FIFO cost layers from purchase orders + bills, oldest first.
  const fifoLayers = useMemo(
    () => buildFifoLayers(purchaseOrders, bills, inventory),
    [purchaseOrders, bills, inventory]
  );

  const getAvgCost = useCallback((item: InventoryItem): number => {
    // FIFO first: the stock on hand is valued from the newest purchase layers.
    const fifoAvg = fifoRemainingAvgCost(layersForItem(fifoLayers, item), Math.max(0, Number(item.qty) || 0));
    if (fifoAvg > 0) return fifoAvg;
    const key = (item.uniqueCode || item.sku || item.name).trim().toLowerCase();
    const byKey = poAvgCostMap.get(`k:${key}`);
    if (byKey && byKey.qty > 0) return byKey.value / byKey.qty;
    const byId = poAvgCostMap.get(`id:${item.id}`);
    if (byId && byId.qty > 0) return byId.value / byId.qty;
    return item.costPrice || 0;
  }, [fifoLayers, poAvgCostMap]);

  const stockCategories = useMemo(
    () => Array.from(new Set(inventory.map(i => i.category).filter(Boolean))).sort(),
    [inventory]
  );

  const getStockValuation = useMemo(
    () => buildStockValuation(purchaseOrders, bills, inventory),
    [purchaseOrders, bills, inventory]
  );

  const showInventoryTable = ["078", "080", "082", "083", "148", "149"].includes(report.code);
  const isPnL = ["121", "123", "125", "127", "130"].includes(report.code);
  const showInvoicePnL = report.code === "130" || (isPnL && plView === "invoice");

  const reportRootRef = useRef<HTMLDivElement>(null);
  useSortableTables(reportRootRef, [report.code, fromDate, toDate, productSearch, invoiceSearch, customerSearch, receiptSearch, txnSearch, categoryFilter, selectedProductKey, productTypeFilter, viewMultiSelected, stockSearch, stockCategoryFilter, discountSearch, discountCustomer, discountOnly, nominalSearch, nominalAccountFilter, nominalPayMethod, nominalView, plView, plInvoiceSearch, plCustomerFilter, plProfitFilter]);

  return (
    <div className="space-y-6" ref={reportRootRef}>

      {/* Header */}
      <div className="flex items-center gap-4 flex-wrap">
        <button onClick={onBack} className="flex items-center gap-1 text-primary hover:underline text-sm">
          <ArrowLeft className="w-4 h-4" /> Back to Reports
        </button>
        <h1 className="text-xl font-bold">{report.code} - {report.title}</h1>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap bg-card border rounded-lg p-3">
        <Filter className="w-4 h-4 text-muted-foreground" />
        <DateRangePicker from={fromDate} to={toDate} onFromChange={setFromDate} onToChange={setToDate} />
        {(fromDate || toDate) && (
          <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setFromDate(undefined); setToDate(undefined); }}>
            Clear
          </Button>
        )}
        {isPnL && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground">Tax %:</span>
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={salesTaxRate}
                onChange={(e) => setSalesTaxRate(e.target.value)}
                placeholder="Sales tax"
                className="h-8 text-xs w-28"
              />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={incomeTaxRate}
                onChange={(e) => setIncomeTaxRate(e.target.value)}
                placeholder="Income tax"
                className="h-8 text-xs w-28"
              />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
            {(salesTaxRate || incomeTaxRate) && (
              <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setSalesTaxRate(""); setIncomeTaxRate(""); }}>
                Reset tax
              </Button>
            )}
          </div>
        )}
        {showInvoicePnL && (
          <>
            {report.code === "130" && (
              <div className="flex items-center gap-1 rounded-lg border p-0.5">
                <Button variant={pl130View === "project" ? "default" : "ghost"} size="sm" onClick={() => setPl130View("project")}>By Project</Button>
                <Button variant={pl130View === "invoice" ? "default" : "ghost"} size="sm" onClick={() => setPl130View("invoice")}>By Invoice</Button>
                <Button variant={pl130View === "voucher" ? "default" : "ghost"} size="sm" onClick={() => setPl130View("voucher")}>Site Statement</Button>

              </div>
            )}
            <Input value={plInvoiceSearch} onChange={(e) => setPlInvoiceSearch(e.target.value)} placeholder="Search invoice, document, project or customer" className="h-8 text-xs w-full sm:w-64" />
            <Input value={plCustomerFilter} onChange={(e) => setPlCustomerFilter(e.target.value)} placeholder="Filter customer" className="h-8 text-xs w-full sm:w-44" />
            <Select value={plProfitFilter} onValueChange={setPlProfitFilter}>
              <SelectTrigger className="h-8 text-xs w-36"><SelectValue placeholder="Profit filter" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All results</SelectItem>
                <SelectItem value="profit">Profitable only</SelectItem>
                <SelectItem value="loss">Loss-making only</SelectItem>
              </SelectContent>
            </Select>
          </>
        )}
        {showInventoryTable && (
          <>
            <div className="relative">
              <Input
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search name, SKU, model…"
                className="h-8 text-xs w-56"
              />
            </div>
            <Select value={stockCategoryFilter} onValueChange={setStockCategoryFilter}>
              <SelectTrigger className="h-8 text-xs w-40"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {stockCategories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            {(stockSearch || stockCategoryFilter !== "all") && (
              <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setStockSearch(""); setStockCategoryFilter("all"); }}>
                Reset
              </Button>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-2 flex-wrap max-w-full">
          {["037", "085"].includes(report.code) && <GoogleSheetSync />}
          <Button disabled={salesDetailUnavailable} variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => {
            if (!exportVisibleTableCSV(report, dateRange)) exportCSV(report, filteredData, dateRange);
          }}>
            <Download className="w-3.5 h-3.5" /> CSV
          </Button>
          <Button disabled={salesDetailUnavailable} variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => {
            const tableEl = document.getElementById("report-print-table");
            const reconEl = document.getElementById("report-reconciliation-panel");
            const noteEl = document.getElementById("report-outstanding-note");
            const chartsEl = document.getElementById("report-pl-charts");
            const extra = [reconEl?.outerHTML, noteEl?.outerHTML, chartsEl?.outerHTML].filter(Boolean).join("") || undefined;
            if (tableEl) exportTablePrint(report.title, dateRange, tableEl.outerHTML, companyName, extra);
            else exportPDF(report, filteredData, dateRange);
          }}>
            <FileText className="w-3.5 h-3.5" /> PDF
          </Button>
          <Button disabled={salesDetailUnavailable} variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => {
            const tableEl = document.getElementById("report-print-table");
            const reconEl = document.getElementById("report-reconciliation-panel");
            const noteEl = document.getElementById("report-outstanding-note");
            const chartsEl = document.getElementById("report-pl-charts");
            const extra = [reconEl?.outerHTML, noteEl?.outerHTML, chartsEl?.outerHTML].filter(Boolean).join("") || undefined;
            if (tableEl) {
              exportTablePrint(report.title, dateRange, tableEl.outerHTML, companyName, extra);
            } else {
              exportPDF(report, filteredData, dateRange);
            }
          }}>
            <FileText className="w-3.5 h-3.5" /> Print
          </Button>

        </div>
      </div>

      {/* Inventory Table Reports */}
      {showInventoryTable && inventoryTableData && (
        <div className="bg-card rounded-lg border p-6">
          <h2 className="text-lg font-semibold mb-4">{report.title} ({inventoryTableData.length} items)</h2>
          {inventoryTableData.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-8">No items found for this report.</p>
          ) : (
            <div className="overflow-x-auto">
              <table id="report-print-table" className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Item</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">SKU</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Model</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty</th>
                    {report.code === "148" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Avg Purchase Price</th>}
                    {report.code === "148" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Avg Cost (FIFO)</th>}
                    {report.code === "148" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Stock Value</th>}
                    {report.code === "149" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Avg Cost (FIFO)</th>}
                    {report.code === "149" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Inventory Cost Price</th>}
                    {report.code === "149" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Difference</th>}
                    {report.code === "149" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Value @ Avg</th>}
                    {report.code === "149" && <th className="text-right px-3 py-2 font-medium text-muted-foreground">Value @ Inventory Cost</th>}
                  </tr>
                </thead>
                <tbody>
                  {inventoryTableData.map((item, idx) => {
                    // FIFO valuation: average cost of the stock actually on hand
                    // (newest remaining purchase layers), with fallbacks.
                    const valuation = getStockValuation(item);
                    const avgCost = valuation.remainingAverage;
                    const stockValue = valuation.stockValue;
                    return (
                      <tr key={item.id} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium"><HighlightText text={item.name} query={stockSearch} /></td>
                        <td className="px-3 py-2 text-muted-foreground"><HighlightText text={item.sku} query={stockSearch} /></td>
                        <td className="px-3 py-2 text-muted-foreground">{item.model ? <HighlightText text={item.model} query={stockSearch} /> : "—"}</td>
                        <td className="px-3 py-2"><HighlightText text={item.category} query={stockSearch} /></td>
                        <td className={`px-3 py-2 text-right font-semibold ${item.qty <= item.reorderLevel ? "text-destructive" : ""}`}>{item.qty}</td>
                        {report.code === "148" && <td className="px-3 py-2 text-right">{formatCurrency(valuation.purchaseAverage)}</td>}
                        {report.code === "148" && <td className="px-3 py-2 text-right text-primary font-medium">{formatCurrency(avgCost)}</td>}
                        {report.code === "148" && <td className="px-3 py-2 text-right font-semibold">{formatCurrency(stockValue)}</td>}
                        {report.code === "149" && <td className="px-3 py-2 text-right text-primary font-medium">{formatCurrency(avgCost)}</td>}
                        {report.code === "149" && <td className="px-3 py-2 text-right">{formatCurrency(Number(item.costPrice) || 0)}</td>}
                        {report.code === "149" && <td className={`px-3 py-2 text-right ${(Number(item.costPrice) || 0) - avgCost < 0 ? "text-destructive" : ""}`}>{formatCurrency((Number(item.costPrice) || 0) - avgCost)}</td>}
                        {report.code === "149" && <td className="px-3 py-2 text-right font-semibold">{formatCurrency(stockValue)}</td>}
                        {report.code === "149" && <td className="px-3 py-2 text-right font-semibold">{formatCurrency((item.qty || 0) * (Number(item.costPrice) || 0))}</td>}
                      </tr>
                    );
                  })}
                </tbody>
                {report.code === "148" && (
                  <tfoot>
                    <tr className="border-t-2 font-bold bg-muted/40">
                      <td className="px-3 py-2" colSpan={5}>Total Products: {inventoryTableData.length}</td>
                      <td className="px-3 py-2 text-right">{inventoryTableData.reduce((s, i) => s + (i.qty || 0), 0)}</td>
                      <td className="px-3 py-2" colSpan={2}>Total Stock Valuation</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(inventoryTableData.reduce((s, i) => s + getStockValuation(i).stockValue, 0))}</td>
                    </tr>
                  </tfoot>
                )}
                {report.code === "149" && (
                  <tfoot>
                    <tr className="border-t-2 font-bold bg-muted/40">
                      <td className="px-3 py-2" colSpan={5}>Total Products: {inventoryTableData.length}</td>
                      <td className="px-3 py-2 text-right">{inventoryTableData.reduce((s, i) => s + (i.qty || 0), 0)}</td>
                      <td className="px-3 py-2" colSpan={3}>Totals</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(inventoryTableData.reduce((s, i) => s + getStockValuation(i).stockValue, 0))}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(inventoryTableData.reduce((s, i) => s + (i.qty || 0) * (Number(i.costPrice) || 0), 0))}</td>
                    </tr>
                  </tfoot>
                )}

              </table>
            </div>
          )}
        </div>
      )}

      {/* P&L Reports */}
      {isPnL && (
        <>
          {report.code !== "130" && (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-lg font-semibold">Income Statement view</h2>
              <div className="flex rounded-md border bg-card p-1">
                <Button variant={plView === "summary" ? "default" : "ghost"} size="sm" onClick={() => setPlView("summary")}>Summary</Button>
                <Button variant={plView === "invoice" ? "default" : "ghost"} size="sm" onClick={() => setPlView("invoice")}>By Invoice</Button>
              </div>
            </div>
          )}
          {report.code === "130" && pl130View === "voucher" ? (
            <SiteVoucherStatement
              customers={customers}
              invoices={invoices}
              inventory={inventory}
              getAvgCost={getAvgCost}
              fifoLayers={fifoLayers}
              fromDate={fromDate}
              toDate={toDate}
              companyName={companyName}
              salesTaxRate={Number(salesTaxRate) || 0}
              search={plInvoiceSearch}
              customer={plCustomerFilter}
              updateInvoice={updateInvoice}
            />
          ) : report.code === "130" && pl130View === "project" ? (

            <ProfitLossByProject
              customers={customers}
              invoices={invoices}
              inventory={inventory}
              getAvgCost={getAvgCost}
              fifoLayers={fifoLayers}
              fromDate={fromDate}
              toDate={toDate}
              dateRange={dateRange}
              companyName={companyName}
              salesTaxRate={Number(salesTaxRate) || 0}
              search={plInvoiceSearch}
              customer={plCustomerFilter}
              profitFilter={plProfitFilter}
              updateInvoice={updateInvoice}
            />
          ) : showInvoicePnL ? (
            <ProfitLossByInvoice
              customers={customers}
              invoices={invoices}
              inventory={inventory}
              getAvgCost={getAvgCost}
              fifoLayers={fifoLayers}
              fromDate={fromDate}
              toDate={toDate}
              dateRange={dateRange}
              companyName={companyName}
              salesTaxRate={Number(salesTaxRate) || 0}
              search={plInvoiceSearch}
              customer={plCustomerFilter}
              profitFilter={plProfitFilter}
              updateInvoice={updateInvoice}
            />
          ) : (
            <>
              <IncomeStatement
            report={report}
            invoices={invoices}
            expenses={expenses}
            bills={bills}
            inventory={inventory}
            getAvgCost={getAvgCost}
            fromDate={fromDate}
            toDate={toDate}
            dateRange={dateRange}
            companyName={companyName}
            salesTaxRate={Number(salesTaxRate) || 0}
            incomeTaxRate={Number(incomeTaxRate) || 0}
            onStats={setPlStats}
              />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: "Total Revenue", value: plStats?.netSales ?? 0, cls: "text-primary" },
              { label: "Total Expenses", value: (plStats ? plStats.costOfSales + plStats.operatingExpenses + plStats.incomeTax : 0), cls: "text-destructive" },
              { label: "Net Profit", value: plStats?.netIncome ?? 0, cls: "text-success" },
            ].map((m) => (
              <div key={m.label} className="bg-card border rounded-lg p-4">
                <p className="text-sm text-muted-foreground">{m.label}</p>
                <p className={`text-2xl font-bold ${m.cls}`} title={formatCurrency(m.value)}>{formatCompactAmount(m.value)}</p>
                <p className="text-[11px] text-muted-foreground italic capitalize leading-snug mt-1">{amountToWords(m.value)}</p>
              </div>
            ))}
          </div>
          {(() => {
            const saleInvs = uniqueInvoicesById(invoices.filter(countsAsSale))
              .filter(i => inRange(i.date, fromDate, toDate));
            const receivable = saleInvs.reduce((s, inv) => s + getInvoicePaymentSummary(inv, receipts).remaining, 0);
            const advance = saleInvs.reduce((s, inv) => s + getInvoicePaymentSummary(inv, receipts).overpaid, 0);
            const payable = kpiData.outstandingPayables || 0;

            // Breakdown rows
            const receivableRows = (() => {
              const map = new Map<string, { name: string; amount: number; docs: string[] }>();
              saleInvs.forEach(inv => {
                const r = getInvoicePaymentSummary(inv, receipts).remaining;
                if (r <= 0) return;
                const key = normName(inv.customer) || "walk-in";
                const cur = map.get(key) || { name: inv.customer || "Walk-in Customer", amount: 0, docs: [] };
                cur.amount += r; cur.docs.push(inv.number);
                map.set(key, cur);
              });
              return [...map.values()].sort((a, b) => b.amount - a.amount);
            })();
            const advanceRows = (() => {
              const map = new Map<string, { name: string; amount: number; docs: string[] }>();
              saleInvs.forEach(inv => {
                const o = getInvoicePaymentSummary(inv, receipts).overpaid;
                if (o <= 0) return;
                const key = normName(inv.customer) || "walk-in";
                const cur = map.get(key) || { name: inv.customer || "Walk-in Customer", amount: 0, docs: [] };
                cur.amount += o; cur.docs.push(inv.number);
                map.set(key, cur);
              });
              return [...map.values()].sort((a, b) => b.amount - a.amount);
            })();
            const payableRows = (() => {
              const map = new Map<string, { name: string; amount: number; docs: string[] }>();
              bills.filter(b => b.status !== "paid").forEach(bill => {
                const paid = purchasePayments
                  .filter(p => normName(p.billNumber) === normName(bill.number) && normName(p.supplier) === normName(bill.supplier))
                  .reduce((s, p) => s + (p.amount || 0), 0);
                const due = Math.max(0, (bill.amount || 0) - paid);
                if (due <= 0) return;
                const key = normName(bill.supplier) || "unknown";
                const cur = map.get(key) || { name: bill.supplier || "Unknown Supplier", amount: 0, docs: [] };
                cur.amount += due; cur.docs.push(bill.number);
                map.set(key, cur);
              });
              return [...map.values()].sort((a, b) => b.amount - a.amount);
            })();

            const cards = [
              { key: "receivable" as const, label: "Outstanding Receivables (Customers)", value: receivable, cls: "text-destructive" },
              { key: "advance" as const, label: "Customer Advances / Overpaid", value: advance, cls: "text-success" },
              { key: "payable" as const, label: "Outstanding Payables (Suppliers)", value: payable, cls: "text-destructive" },
            ];
            const activeRows = outstandingView === "receivable" ? receivableRows : outstandingView === "advance" ? advanceRows : outstandingView === "payable" ? payableRows : [];
            const activeTitle = cards.find(c => c.key === outstandingView)?.label || "";
            return (
              <div id="report-outstanding-note" className="bg-card border rounded-lg p-4">

                <p className="text-sm font-semibold mb-2">Note — Outstanding Balances</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  {cards.map(c => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setOutstandingView(prev => prev === c.key ? null : c.key)}
                      className={`text-left rounded-lg border p-3 transition-all hover:shadow-md hover:border-primary/40 ${outstandingView === c.key ? "border-primary ring-2 ring-primary/20 bg-primary/5" : "border-transparent"}`}
                    >
                      <p className="text-muted-foreground text-xs">{c.label}</p>
                      <p className={`font-semibold ${c.cls}`}>{formatCurrency(c.value)}</p>
                      <p className="text-[10px] text-muted-foreground mt-1 underline underline-offset-2">
                        {outstandingView === c.key ? "Hide breakdown" : "Click to view breakdown"}
                      </p>
                    </button>
                  ))}
                </div>
                {outstandingView && (
                  <div className="mt-3 border rounded-lg overflow-hidden">
                    <p className="px-3 py-2 text-xs font-semibold bg-muted/60 border-b">{activeTitle} — Breakdown</p>
                    {activeRows.length === 0 ? (
                      <p className="text-xs text-muted-foreground px-3 py-3">No records found.</p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b bg-muted/30 text-muted-foreground">
                            <th className="text-left px-3 py-1.5 font-medium">#</th>
                            <th className="text-left px-3 py-1.5 font-medium">{outstandingView === "payable" ? "Supplier" : "Customer"}</th>
                            <th className="text-left px-3 py-1.5 font-medium">{outstandingView === "payable" ? "Bill(s)" : "Invoice(s)"}</th>
                            <th className="text-right px-3 py-1.5 font-medium">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeRows.map((r, i) => (
                            <tr key={r.name} className="border-b last:border-0">
                              <td className="px-3 py-1.5">{i + 1}</td>
                              <td className="px-3 py-1.5 font-medium">{r.name}</td>
                              <td className="px-3 py-1.5 text-muted-foreground">{r.docs.join(", ")}</td>
                              <td className="px-3 py-1.5 text-right font-semibold">{formatCurrency(r.amount)}</td>
                            </tr>
                          ))}
                          <tr className="bg-muted/40 font-bold">
                            <td colSpan={3} className="px-3 py-1.5 text-right">Total</td>
                            <td className="px-3 py-1.5 text-right">{formatCurrency(activeRows.reduce((s, r) => s + r.amount, 0))}</td>
                          </tr>
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground mt-2 italic">
                  Outstanding balances are shown for information only and are not part of the profit calculation.
                </p>
              </div>
            );
          })()}
          {(() => {
            if (!plStats) {
              return (
                <div className="bg-card rounded-2xl border p-6 shadow-soft">
                  <h2 className="text-xl font-semibold">Profit &amp; Loss + Operating Expenses</h2>
                  <p className="text-muted-foreground text-sm text-center py-12">No data available. Add invoices and expenses to see reports.</p>
                </div>
              );
            }
            const expRows = (() => {
              const map = new Map<string, number>();
              expenses.filter(e => inRange(e.date, fromDate, toDate)).forEach(e => {
                const key = e.category || "Other";
                map.set(key, (map.get(key) || 0) + (e.amount || 0));
              });
              return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
            })();
            const expenseColors = [
              "hsl(var(--destructive))",
              "hsl(var(--warning))",
              "hsl(var(--accent))",
              "hsl(var(--primary))",
              "hsl(var(--success))",
              "hsl(var(--muted-foreground))",
            ];
            const chartRows = [
              { name: "Net Sales", value: plStats.netSales, fill: "url(#plgrad-sales)", group: "P&L" },
              { name: "Cost of Sales", value: plStats.costOfSales, fill: "url(#plgrad-cogs)", group: "P&L" },
              { name: "Gross Income", value: plStats.grossIncome, fill: "url(#plgrad-gross)", group: "P&L" },
              { name: "Operating Expenses", value: plStats.operatingExpenses, fill: "url(#plgrad-exp)", group: "P&L" },
              ...(plStats.incomeTax > 0 ? [{ name: "Income Tax", value: plStats.incomeTax, fill: "url(#plgrad-tax)", group: "P&L" }] : []),
              { name: "Profit", value: plStats.netIncome, fill: "url(#plgrad-profit)", group: "P&L" },
            ];
            const gradDefs = [
              { id: "plgrad-sales", stops: ["#60a5fa", "#3b82f6"] },
              { id: "plgrad-cogs", stops: ["#fb923c", "#f97316"] },
              { id: "plgrad-gross", stops: ["#34d399", "#22c55e"] },
              { id: "plgrad-exp", stops: ["#f87171", "#ef4444"] },
              { id: "plgrad-tax", stops: ["#a78bfa", "#8b5cf6"] },
              { id: "plgrad-profit", stops: plStats.netIncome >= 0 ? ["#4ade80", "#16a34a"] : ["#f87171", "#dc2626"] },
            ];
            return (
              <div id="report-pl-charts" className="space-y-4">
                <div className="bg-card rounded-2xl border p-6 shadow-soft">
                  <div className="pl-chart-header mb-2 flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold">Profit &amp; Loss</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Financial summary for the selected period</p>
                    </div>
                    <p className="pl-chart-date shrink-0 text-right text-xs font-semibold text-primary">{dateRange}</p>
                  </div>
                  <ResponsiveContainer width="100%" height={380}>
                  <BarChart data={chartRows} margin={{ top: 24, right: 12, left: 12, bottom: 60 }} barCategoryGap="18%">
                    <defs>
                      {gradDefs.map((g) => (
                        <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={g.stops[0]} stopOpacity={1} />
                          <stop offset="100%" stopColor={g.stops[1]} stopOpacity={0.85} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke="hsl(var(--muted-foreground))"
                      tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }}
                      interval={0}
                      angle={-35}
                      textAnchor="end"
                      axisLine={{ stroke: "hsl(var(--border))" }}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="hsl(var(--muted-foreground))"
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                      tickFormatter={(v: number) => formatCompactAmount(v)}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "hsl(var(--muted) / 0.35)" }}
                      formatter={(v: number, _n: string, p: any) => {
                        const pct = plStats.netSales ? ((v / plStats.netSales) * 100).toFixed(1) : "0.0";
                        return [formatCurrency(v), `${p.payload.name} · ${p.payload.group}${p.payload.group === "P&L" ? ` (${pct}% of Net Sales)` : ""}`];
                      }}
                      contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "10px", fontSize: "12px" }}
                    />
                    <Bar dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={52}>
                      {chartRows.map((d) => (
                        <Cell key={d.name} fill={d.fill} />
                      ))}
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(v: number) => formatCompactAmount(v)}
                        className="fill-foreground text-[10px] font-medium"
                      />
                    </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="bg-card rounded-2xl border p-6 shadow-soft">
                  <div className="pl-chart-header mb-2 flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold">Operating Expense Breakdown</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Category-wise expenses for the selected period</p>
                    </div>
                    <p className="pl-chart-date shrink-0 text-right text-xs font-semibold text-primary">{dateRange}</p>
                  </div>
                  {expRows.length === 0 ? (
                    <p className="text-muted-foreground text-sm text-center py-12">No operating expenses found for the selected period.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={360}>
                      <BarChart data={expRows} margin={{ top: 24, right: 12, left: 12, bottom: 60 }} barCategoryGap="22%">
                        <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis
                          dataKey="name"
                          stroke="hsl(var(--muted-foreground))"
                          tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }}
                          interval={0}
                          angle={-35}
                          textAnchor="end"
                          axisLine={{ stroke: "hsl(var(--border))" }}
                          tickLine={false}
                        />
                        <YAxis
                          stroke="hsl(var(--muted-foreground))"
                          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                          tickFormatter={(v: number) => formatCompactAmount(v)}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "hsl(var(--muted) / 0.35)" }}
                          formatter={(v: number, _name: string, item: any) => [formatCurrency(v), item.payload.name]}
                          contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "10px", fontSize: "12px" }}
                        />
                        <Bar dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={58}>
                          {expRows.map((row, index) => (
                            <Cell key={row.name} fill={expenseColors[index % expenseColors.length]} />
                          ))}
                          <LabelList
                            dataKey="value"
                            position="top"
                            formatter={(v: number) => formatCompactAmount(v)}
                            className="fill-foreground text-[10px] font-medium"
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            );
          })()}
            </>
          )}
        </>
      )}

      {/* Cash Flow */}
      {report.code === "220" && (
        <div className="bg-card rounded-lg border p-6">
          <h2 className="text-lg font-semibold mb-4">Cash Flow Trend</h2>
          {filteredData.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-8">No data available.</p>
          ) : (
            <ResponsiveContainer width="100%" height={350}>
              <LineChart data={filteredData.map((m) => ({ ...m, net: m.sales - m.expenses }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                <YAxis stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                <Tooltip contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
                <Legend />
                <Line type="monotone" dataKey="sales" stroke="hsl(var(--primary))" strokeWidth={2} name="Inflow" />
                <Line type="monotone" dataKey="expenses" stroke="hsl(var(--destructive))" strokeWidth={2} name="Outflow" />
                <Line type="monotone" dataKey="net" stroke="hsl(var(--success))" strokeWidth={2} strokeDasharray="5 5" name="Net Cash Flow" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      )}

      {["060", "061"].includes(report.code) && (() => {
        const wantsCash = report.code === "060";
        const rows = ledger.filter(entry => {
          const isCash = /cash|petty/i.test(entry.bank || "");
          return (wantsCash ? isCash : !isCash) && inRange(entry.date, fromDate, toDate);
        });
        return <div className="bg-card rounded-lg border p-6 overflow-x-auto">
          <h2 className="text-lg font-semibold mb-4">{report.title} ({rows.length} entries)</h2>
          <table id="report-print-table" className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Date</th><th className="text-left px-3 py-2">Account</th><th className="text-left px-3 py-2">Description</th><th className="text-left px-3 py-2">Reference</th><th className="text-right px-3 py-2">Incoming</th><th className="text-right px-3 py-2">Outgoing</th></tr></thead><tbody>{rows.map((entry, index) => <tr key={entry.id} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2">{formatDate(entry.date)}</td><td className="px-3 py-2 font-medium">{entry.bank}</td><td className="px-3 py-2">{entry.description}</td><td className="px-3 py-2">{entry.reference || "—"}</td><td className="px-3 py-2 text-right text-success">{entry.type === "incoming" ? formatCurrency(entry.amount) : "—"}</td><td className="px-3 py-2 text-right text-destructive">{entry.type === "outgoing" ? formatCurrency(entry.amount) : "—"}</td></tr>)}</tbody><tfoot><tr className="border-t-2 font-bold"><td className="px-3 py-2" colSpan={5}>Net movement</td><td className="px-3 py-2 text-right">{formatCurrency(rows.filter(row => row.type === "incoming").reduce((sum, row) => sum + row.amount, 0))}</td><td className="px-3 py-2 text-right">{formatCurrency(rows.filter(row => row.type === "outgoing").reduce((sum, row) => sum + row.amount, 0))}</td></tr></tfoot></table>
        </div>;
      })()}

      {report.code === "221" && <div className="bg-card rounded-lg border p-6 overflow-x-auto">
        <h2 className="text-lg font-semibold mb-4">Bank Balances ({accounts.length} accounts)</h2>
        <table id="report-print-table" className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Account</th><th className="text-left px-3 py-2">Title</th><th className="text-left px-3 py-2">Code</th><th className="text-left px-3 py-2">Currency</th><th className="text-right px-3 py-2">Balance</th></tr></thead><tbody>{accounts.map((account, index) => <tr key={account.id} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2 font-medium">{account.name}</td><td className="px-3 py-2">{account.accountTitle}</td><td className="px-3 py-2">{account.code}</td><td className="px-3 py-2">{account.currency}</td><td className="px-3 py-2 text-right font-semibold">{formatCurrency(account.balance)}</td></tr>)}</tbody><tfoot><tr className="border-t-2 font-bold"><td className="px-3 py-2" colSpan={5}>Total</td><td className="px-3 py-2 text-right">{formatCurrency(accounts.reduce((sum, account) => sum + account.balance, 0))}</td></tr></tfoot></table>
      </div>}

      {/* Income Statement / Balance Sheet / Overview */}
      {report.code === "129" && (() => {
        const stockValue = inventory.reduce((sum, item) => sum + Math.max(0, item.qty) * (item.costPrice || 0), 0);
        const fixedAssets = assets.reduce((sum, asset) => sum + asset.value, 0);
        const totalAssets = kpiData.bankBalance + kpiData.outstandingReceivables + stockValue + fixedAssets;
        const equity = totalAssets - kpiData.outstandingPayables;
        const rows = [
          { label: "Cash & bank", amount: kpiData.bankBalance },
          { label: "Accounts receivable", amount: kpiData.outstandingReceivables },
          { label: "Inventory", amount: stockValue },
          { label: "Fixed assets", amount: fixedAssets },
        ];
        return <div className="bg-card rounded-lg border p-6 overflow-x-auto"><h2 className="text-lg font-semibold mb-4">Balance Sheet — {dateRange}</h2><table id="report-print-table" data-no-sort className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Description</th><th className="text-right px-3 py-2">Amount</th></tr></thead><tbody><tr className="font-bold bg-muted/30"><td className="px-3 py-2">Assets</td><td /></tr>{rows.map(row => <tr key={row.label} className="border-b"><td className="px-3 py-2 pl-8">{row.label}</td><td className="px-3 py-2 text-right">{formatCurrency(row.amount)}</td></tr>)}<tr className="font-bold border-t-2"><td className="px-3 py-2">Total assets</td><td className="px-3 py-2 text-right">{formatCurrency(totalAssets)}</td></tr><tr className="font-bold bg-muted/30"><td className="px-3 py-2">Liabilities & equity</td><td /></tr><tr className="border-b"><td className="px-3 py-2 pl-8">Accounts payable</td><td className="px-3 py-2 text-right">{formatCurrency(kpiData.outstandingPayables)}</td></tr><tr className="border-b"><td className="px-3 py-2 pl-8">Owner's equity / retained earnings</td><td className="px-3 py-2 text-right">{formatCurrency(equity)}</td></tr><tr className="font-bold border-t-2"><td className="px-3 py-2">Total liabilities & equity</td><td className="px-3 py-2 text-right">{formatCurrency(kpiData.outstandingPayables + equity)}</td></tr></tbody></table></div>;
      })()}

      {["240", "307"].includes(report.code) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-card rounded-lg border p-6">
            <h2 className="text-lg font-semibold mb-4">Expense Breakdown</h2>
            {expenseBreakdown.every(e => e.value === 0) ? (
              <p className="text-muted-foreground text-sm text-center py-8">No expenses recorded yet.</p>
            ) : (
              <div className="flex items-center gap-6">
                <div className="w-48 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={expenseBreakdown.filter(e => e.value > 0)} dataKey="value" cx="50%" cy="50%" outerRadius={80} strokeWidth={0}>
                        {expenseBreakdown.filter(e => e.value > 0).map((entry, i) => <Cell key={i} fill={entry.color} />)}
                      </Pie>
                      <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2">
                  {expenseBreakdown.filter(e => e.value > 0).map((item) => (
                    <div key={item.name} className="flex items-center gap-2 text-sm">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                      <span className="text-muted-foreground">{item.name}</span>
                      <span className="font-medium ml-auto">{formatCurrency(item.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="bg-card rounded-lg border p-6 space-y-4">
            <h2 className="text-lg font-semibold">Key Metrics</h2>
            {[
              { label: "Bank Balance", value: kpiData.bankBalance, color: "text-primary" },
              { label: "Outstanding Receivables", value: kpiData.outstandingReceivables, color: "text-amber-500" },
              { label: "Outstanding Payables", value: kpiData.outstandingPayables, color: "text-destructive" },
              { label: "Profit Margin", value: kpiData.totalSales > 0 ? `${((kpiData.netProfit / kpiData.totalSales) * 100).toFixed(1)}%` : "0.0%", color: "text-success", raw: true },
            ].map((m) => (
              <div key={m.label} className="flex items-center justify-between py-2 border-b last:border-0">
                <span className="text-sm text-muted-foreground">{m.label}</span>
                <span className={`font-semibold ${m.color}`}>{(m as any).raw ? m.value : formatCurrency(m.value as number)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Discount Report (By Customer) — 038 */}
      {report.code === "265" && (() => {
        const tokens = tokenize(swSearch);
        const rows = (solarWashing || [])
          .filter(r => inRange(r.date, fromDate, toDate))
          .filter(r => swType === "all" || r.type === swType)
          .filter(r => matchCustomerTokens(tokens, r.customer, r.phone, r.address, r.issue, r.notes))
          .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
        const totalAmount = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const totalPanels = rows.reduce((s, r) => s + (Number(r.panels) || 0), 0);
        const washCount = rows.filter(r => r.type === "washing").length;
        const complaintCount = rows.filter(r => r.type === "complaint").length;
        return (
          <div className="bg-card rounded-lg border p-6">
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <h2 className="text-lg font-semibold">Solar Washing &amp; Complaints — {rows.length} records</h2>
              <div className="flex items-center gap-2 flex-wrap">
                <Input
                  value={swSearch}
                  onChange={(e) => setSwSearch(e.target.value)}
                  placeholder="Search customer, phone, address, issue…"
                  className="h-9 w-full sm:w-64"
                />
                <Select value={swType} onValueChange={(v) => setSwType(v as typeof swType)}>
                  <SelectTrigger className="h-9 text-xs w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    <SelectItem value="washing">Washing</SelectItem>
                    <SelectItem value="complaint">Complaints</SelectItem>
                  </SelectContent>
                </Select>
                {(swSearch || swType !== "all") && (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setSwSearch(""); setSwType("all"); }}>Reset</Button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              {[
                { label: "Washing Jobs", value: String(washCount) },
                { label: "Complaints", value: String(complaintCount) },
                { label: "Panels Washed", value: String(totalPanels) },
                { label: "Total Amount", value: formatCurrency(totalAmount) },
              ].map(c => (
                <div key={c.label} className="border rounded-lg p-3">
                  <p className="text-xs text-muted-foreground">{c.label}</p>
                  <p className="text-lg font-semibold">{c.value}</p>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table id="report-print-table" className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Type</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Phone</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Address</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Issue / Notes</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Panels</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={9} className="text-center py-6 text-muted-foreground">No records in this range.</td></tr>
                  ) : rows.map((r, i) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-3 py-2 capitalize">{r.type}</td>
                      <td className="px-3 py-2 font-medium"><HighlightText text={r.customer} query={swSearch} /></td>
                      <td className="px-3 py-2"><HighlightText text={r.phone || "—"} query={swSearch} /></td>
                      <td className="px-3 py-2"><HighlightText text={r.address || "—"} query={swSearch} /></td>
                      <td className="px-3 py-2"><HighlightText text={r.type === "complaint" ? (r.issue || r.notes || "—") : (r.notes || "—")} query={swSearch} /></td>
                      <td className="px-3 py-2 text-right">{r.type === "washing" ? r.panels : "—"}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/30 font-semibold">
                    <td className="px-3 py-2" colSpan={7}>Total</td>
                    <td className="px-3 py-2 text-right">{totalPanels}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(totalAmount)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        );
      })()}

      {report.code === "038" && (() => {
        const saleInvoices = uniqueInvoicesById(invoices.filter(countsAsSale))
          .filter(i => inRange(i.date, fromDate, toDate));

        const rows = saleInvoices.map(inv => {
          const items = inv.items || [];
          const gross = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);
          const lineDiscount = items.reduce(
            (s, it) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0) * (Number(it.discount) || 0) / 100,
            0
          );
          const invoiceDiscount = Number(inv.discount) || 0;
          const totalDiscount = lineDiscount + invoiceDiscount;
          return {
            id: inv.id,
            customer: (inv.customer || "").trim() || "(No Customer)",
            number: inv.number,
            documentNumber: inv.documentNumber || "",
            date: inv.date,
            gross,
            lineDiscount,
            invoiceDiscount,
            totalDiscount,
            pct: gross > 0 ? (totalDiscount / gross) * 100 : 0,
            net: Number(inv.amount) || 0,
          };
        });

        const custList = Array.from(new Set(rows.map(r => r.customer))).sort((a, b) => a.localeCompare(b));
        const tokens = tokenize(discountSearch);
        const visible = rows
          .filter(r => discountOnly !== "with" || r.totalDiscount > 0)
          .filter(r => discountCustomer === "all" || normName(r.customer) === normName(discountCustomer))
          .filter(r => matchCustomerTokens(tokens, r.customer, r.number, r.documentNumber, r.date))
          .sort((a, b) => a.customer.localeCompare(b.customer) || (a.date || "").localeCompare(b.date || ""));

        const totals = visible.reduce((acc, r) => ({
          gross: acc.gross + r.gross,
          lineDiscount: acc.lineDiscount + r.lineDiscount,
          invoiceDiscount: acc.invoiceDiscount + r.invoiceDiscount,
          totalDiscount: acc.totalDiscount + r.totalDiscount,
          net: acc.net + r.net,
        }), { gross: 0, lineDiscount: 0, invoiceDiscount: 0, totalDiscount: 0, net: 0 });

        return (
          <div className="bg-card rounded-lg border p-6">
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <h2 className="text-lg font-semibold">Discount Report (By Customer) — {visible.length} invoices</h2>
              <div className="flex items-center gap-2 flex-wrap">
                <Input
                  value={discountSearch}
                  onChange={(e) => setDiscountSearch(e.target.value)}
                  placeholder="Search customer, invoice #, doc #…"
                  className="h-9 w-full sm:w-64"
                />
                <Select value={discountCustomer} onValueChange={setDiscountCustomer}>
                  <SelectTrigger className="h-9 text-xs w-48"><SelectValue placeholder="Customer" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Customers</SelectItem>
                    {custList.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={discountOnly} onValueChange={setDiscountOnly}>
                  <SelectTrigger className="h-9 text-xs w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="with">Only with discount</SelectItem>
                    <SelectItem value="all">All invoices</SelectItem>
                  </SelectContent>
                </Select>
                {(discountSearch || discountCustomer !== "all" || discountOnly !== "with") && (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setDiscountSearch(""); setDiscountCustomer("all"); setDiscountOnly("with"); }}>
                    Reset
                  </Button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table id="report-print-table" className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc No.</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Gross</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Item Discount</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Invoice Discount</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Discount</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Disc %</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Net Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr><td colSpan={11} className="text-center py-6 text-muted-foreground">No discounted invoices in this range.</td></tr>
                  ) : visible.map((r, i) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2 font-medium"><HighlightText text={r.customer} query={discountSearch} /></td>
                      <td className="px-3 py-2 whitespace-nowrap"><HighlightText text={r.number} query={discountSearch} /></td>
                      <td className="px-3 py-2">{r.documentNumber || "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(r.gross)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(r.lineDiscount)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(r.invoiceDiscount)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-destructive">{formatCurrency(r.totalDiscount)}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{r.pct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
                {visible.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 font-bold bg-muted/30">
                      <td className="px-3 py-2" colSpan={5}>Total ({visible.length} invoices)</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(totals.gross)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(totals.lineDiscount)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(totals.invoiceDiscount)}</td>
                      <td className="px-3 py-2 text-right text-destructive">{formatCurrency(totals.totalDiscount)}</td>
                      <td className="px-3 py-2 text-right">{totals.gross > 0 ? ((totals.totalDiscount / totals.gross) * 100).toFixed(2) : "0.00"}%</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(totals.net)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        );
      })()}


      {/* Sales Reports */}
      {["028", "029", "034", "037", "063", "084", "085", "088", "235", "236", "200", "201", "202", "203"].includes(report.code) && (
        <div className="space-y-6">
          {/* Sales Trend Chart */}
          <div className="bg-card rounded-lg border p-6">
            <h2 className="text-lg font-semibold mb-4">Monthly Sales Trend</h2>
            {filteredData.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-8">No sales data. Add invoices to see trends.</p>
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={filteredData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                  <YAxis stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                  <Tooltip contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
                  <Bar dataKey="sales" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} name="Sales" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Invoice Data Table (028, 037) */}
          {["028", "037"].includes(report.code) && (() => {
            const saleInvoices = uniqueInvoicesById(invoices.filter(countsAsSale));
            const invList = report.code === "037"
              ? saleInvoices.filter(i => getInvoicePaymentSummary(i, receipts).remaining > 0)
              : saleInvoices;
            const invTokens = tokenize(invoiceSearch);
            const filtered = invList.filter(inv => {
              if (inv.date) {
                const d = new Date(inv.date);
                if (!inRange(inv.date, fromDate, toDate)) return false;
              }
              if (!matchCustomerTokens(invTokens, inv.number, inv.customer, (inv as any).documentNumber, inv.status)) return false;
              return true;
            });
            const today = new Date();

            return (
              <div className="bg-card rounded-lg border p-6">
                <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
                  <h2 className="text-lg font-semibold">
                    {report.code === "037" ? "Unpaid Sale Invoices/Credits" : "Sale Invoices/Credits"} (By Date) — {filtered.length} records
                  </h2>
                  <Input
                    value={invoiceSearch}
                    onChange={(e) => setInvoiceSearch(e.target.value)}
                    placeholder="Search invoice / customer / doc..."
                    className="h-9 w-full sm:w-72"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table id="report-print-table" className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice Date</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc No.</th>
                        <th className="text-center px-3 py-2 font-medium text-muted-foreground">Age Days</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Mobile</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((inv, idx) => {
                        const { remaining: balance, overpaid } = getInvoicePaymentSummary(inv, receipts);
                        const invDate = new Date(inv.date);
                        const ageDays = Math.floor((today.getTime() - invDate.getTime()) / (1000 * 60 * 60 * 24));
                        const cust = customers.find(c => normName(c.name) === normName(inv.customer));
                        return (
                          <tr key={inv.id} className="border-b last:border-0 hover:bg-muted/30">
                            <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                            <td className="px-3 py-2 font-medium whitespace-nowrap"><HighlightText text={inv.number} query={invoiceSearch} /></td>
                            <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{formatDate(inv.date)}</td>
                            <td className="px-3 py-2 font-medium"><HighlightText text={inv.customer} query={invoiceSearch} /></td>
                            <td className="px-3 py-2">{inv.documentNumber || "—"}</td>
                            <td className="px-3 py-2 text-center">{ageDays}</td>
                            <td className="px-3 py-2 text-muted-foreground text-xs">{cust?.phone || "—"}</td>
                            <td className="px-3 py-2 text-right font-semibold">{formatCurrency(inv.amount)}</td>
                            <td className={`px-3 py-2 text-right font-medium ${balance > 0 ? "text-destructive" : "text-success"}`}>
                              {formatCurrency(balance)}
                              {overpaid > 0 && <div className="text-[10px] font-normal text-muted-foreground">Advance: {formatCurrency(overpaid)}</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 font-bold bg-muted/30">
                        <td className="px-3 py-2" colSpan={7}>Total ({filtered.length} invoices)</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(filtered.reduce((s, i) => s + i.amount, 0))}</td>
                        <td className="px-3 py-2 text-right text-destructive">{formatCurrency(filtered.reduce((s, inv) => s + getInvoicePaymentSummary(inv, receipts).remaining, 0))}</td>
                      </tr>
                    </tfoot>

                  </table>
                </div>
              </div>
            );
          })()}

          {/* Customer-wise Summary (029, 034, 201) */}
          {["029", "034", "201"].includes(report.code) && (() => {
            // Sum per-invoice clamped remaining so overpayments don't make a customer look negative
            const sumOutstanding = (invs: Invoice[], recs: Receipt[]) =>
              invs.reduce((s, inv) => s + getInvoicePaymentSummary(inv, recs).remaining, 0);
            const sumAdvance = (invs: Invoice[], recs: Receipt[]) =>
              invs.reduce((s, inv) => s + getInvoicePaymentSummary(inv, recs).overpaid, 0);

            // Apply the selected date range to invoices & receipts
            const invoicesInRange = uniqueInvoicesById(
              invoices.filter(i => inRange(i.date, fromDate, toDate) && (report.code === "034" || countsAsSale(i)))
            );
            const receiptsInRange = receipts.filter(r => inRange(r.date, fromDate, toDate));

            // Customer names are the document link in the current data model. Group duplicate
            // customer profiles first so one invoice can never be rendered once per duplicate profile.
            const customerGroups = new Map<string, Customer[]>();
            customers.forEach(customer => {
              const key = normName(customer.name);
              const group = customerGroups.get(key) || [];
              group.push(customer);
              customerGroups.set(key, group);
            });

            const custData = Array.from(customerGroups.values()).map(group => {
              const first = group[0];
              const cust = {
                ...first,
                company: group.find(c => c.company)?.company || first.company,
                email: group.find(c => c.email)?.email || first.email,
                phone: group.find(c => c.phone)?.phone || first.phone,
                address: group.find(c => c.address)?.address || first.address,
              };
              const custInv = invoicesInRange.filter(i => normName(i.customer) === normName(cust.name));
              const custRec = receiptsInRange.filter(r => normName(r.customer) === normName(cust.name));
              const totalBilled = custInv.reduce((s, i) => s + i.amount, 0);
              const totalPaid = custInv.reduce((sum, invoice) => sum + getInvoicePaymentSummary(invoice, custRec).totalPaid, 0);
              const outstanding = sumOutstanding(custInv, custRec);
              const advance = sumAdvance(custInv, custRec);
              return { ...cust, invoiceCount: custInv.length, totalBilled, totalPaid, outstanding, advance, invoices: custInv, receipts: custRec };
            }).filter(c => c.totalBilled > 0 || c.invoiceCount > 0);

            // Catch orphan invoices (customer name doesn't match any customer record, or is blank)
            const knownNames = new Set(customerGroups.keys());
            const orphanInv = invoicesInRange.filter(i => !knownNames.has(normName(i.customer)));
            if (orphanInv.length > 0) {
              const groups = new Map<string, typeof orphanInv>();
              orphanInv.forEach(i => {
                const key = (i.customer || "").trim() || "(No Customer)";
                const group = groups.get(key) || [];
                group.push(i);
                groups.set(key, group);
              });
              groups.forEach((invs, name) => {
                const recs = receiptsInRange.filter(r => normName(r.customer) === normName(name));
                const totalBilled = invs.reduce((s, i) => s + i.amount, 0);
                const totalPaid = invs.reduce((sum, invoice) => sum + getInvoicePaymentSummary(invoice, recs).totalPaid, 0);
                custData.push({
                  id: `orphan-${name}`, name, company: "", email: "", phone: "", address: "",
                  invoiceCount: invs.length,
                  totalBilled,
                  totalPaid,
                  outstanding: sumOutstanding(invs, recs),
                  advance: sumAdvance(invs, recs),
                  invoices: invs,
                  receipts: recs,
                } as any);

              });
            }


            const custTokens = tokenize(customerSearch);
            const visibleCust = custTokens.length
              ? custData.filter((c: any) => matchCustomerTokens(custTokens, c.name, c.company, c.phone, c.email, c.address))
              : custData;

            return (
              <div className="bg-card rounded-lg border p-6">
                <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
                  <h2 className="text-lg font-semibold">
                    {report.code === "034" ? "Customer Statement" : "Sale Invoices/Credits (By Customer)"} — {visibleCust.length} customers
                  </h2>
                  <Input
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customer..."
                    className="h-9 w-full sm:w-64"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table id="report-print-table" className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice Date</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc No.</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Company</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Phone</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Billed</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Paid</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        let __sr = 0;
                        return visibleCust.flatMap(cust =>
                          cust.invoices.length > 0 ? cust.invoices.map((inv) => {
                            const { totalPaid: invPaid, remaining: invOutstanding, overpaid: invOverpaid } = getInvoicePaymentSummary(inv, cust.receipts);
                            __sr += 1;
                            return (
                              <tr key={inv.id} className="border-b last:border-0 hover:bg-muted/30">
                                <td className="px-3 py-2 text-muted-foreground">{__sr}</td>
                                <td className="px-3 py-2 font-medium">{cust.name}</td>
                                <td className="px-3 py-2 whitespace-nowrap">{inv.number}</td>
                                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{formatDate(inv.date)}</td>
                                <td className="px-3 py-2">{inv.documentNumber || "—"}</td>
                                <td className="px-3 py-2 text-muted-foreground">{cust.company || "—"}</td>
                                <td className="px-3 py-2 text-muted-foreground text-xs">{cust.phone || "—"}</td>

                                <td className="px-3 py-2 text-right font-semibold">{formatCurrency(inv.amount)}</td>
                                <td className="px-3 py-2 text-right text-success">{formatCurrency(invPaid)}</td>
                                <td className={`px-3 py-2 text-right font-medium ${invOutstanding > 0 ? "text-destructive" : "text-success"}`}>
                                  {formatCurrency(invOutstanding)}
                                  {invOverpaid > 0 && <div className="text-[10px] font-normal text-muted-foreground">Advance: {formatCurrency(invOverpaid)}</div>}
                                </td>
                              </tr>
                            );
                          }) : (() => {
                            __sr += 1;
                            const n = __sr;
                            return [(
                              <tr key={cust.id} className="border-b last:border-0 hover:bg-muted/30">
                                <td className="px-3 py-2 text-muted-foreground">{n}</td>
                                <td className="px-3 py-2 font-medium">{cust.name}</td>
                                <td className="px-3 py-2">—</td>
                                <td className="px-3 py-2">—</td>
                                <td className="px-3 py-2">—</td>
                                <td className="px-3 py-2 text-muted-foreground">{cust.company || "—"}</td>
                                <td className="px-3 py-2 text-muted-foreground text-xs">{cust.phone || "—"}</td>
                                <td className="px-3 py-2 text-right font-semibold">{formatCurrency(cust.totalBilled)}</td>
                                <td className="px-3 py-2 text-right text-success">{formatCurrency(cust.totalPaid)}</td>
                                <td className={`px-3 py-2 text-right font-medium ${cust.outstanding > 0 ? "text-destructive" : cust.outstanding < 0 ? "text-success" : "text-success"}`}>{formatCurrency(cust.outstanding)}</td>
                              </tr>
                            )];
                          })()
                        );
                      })()}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 font-bold bg-muted/30">
                        <td className="px-3 py-2" colSpan={7}>Total</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(visibleCust.reduce((s, c) => s + c.totalBilled, 0))}</td>
                        <td className="px-3 py-2 text-right text-success">{formatCurrency(visibleCust.reduce((s, c) => s + c.totalPaid, 0))}</td>
                        <td className="px-3 py-2 text-right text-destructive">{formatCurrency(visibleCust.reduce((s, c) => s + c.outstanding, 0))}</td>
                      </tr>
                    </tfoot>

                  </table>
                </div>

                {/* Detailed Customer Statement - show each customer's invoices */}
                {report.code === "034" && visibleCust.map(cust => (
                  <div key={cust.id} className="mt-6 border rounded-lg p-4">
                    <h3 className="font-semibold text-sm mb-1">{cust.name} {cust.company && `— ${cust.company}`}</h3>
                    <p className="text-xs text-muted-foreground mb-3">{cust.phone || ""} {cust.email ? `| ${cust.email}` : ""}</p>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b bg-muted/30">
                          <th className="text-left px-2 py-1.5 w-10">Sr #</th>
                          <th className="text-left px-2 py-1.5">Date</th>
                          <th className="text-left px-2 py-1.5">Invoice #</th>
                          <th className="text-left px-2 py-1.5">Project</th>
                          <th className="text-right px-2 py-1.5">Amount</th>
                          <th className="text-right px-2 py-1.5">Paid</th>
                          <th className="text-right px-2 py-1.5">Balance</th>
                          <th className="text-center px-2 py-1.5">Age Days</th>
                          <th className="text-center px-2 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cust.invoices.map((inv, idx) => {
                          const { totalPaid: paid, remaining: balance, overpaid } = getInvoicePaymentSummary(inv, cust.receipts);
                          const ageDays = Math.floor((new Date().getTime() - new Date(inv.date).getTime()) / (1000 * 60 * 60 * 24));
                          return (
                            <tr key={inv.id} className="border-b last:border-0">
                              <td className="px-2 py-1.5 text-muted-foreground">{idx + 1}</td>
                              <td className="px-2 py-1.5">{formatDate(inv.date)}</td>
                              <td className="px-2 py-1.5">{inv.number}</td>
                              <td className="px-2 py-1.5">{inv.projectName || "—"}</td>
                              <td className="px-2 py-1.5 text-right">{formatCurrency(inv.amount)}</td>
                              <td className="px-2 py-1.5 text-right text-success">{formatCurrency(paid)}</td>
                              <td className={`px-2 py-1.5 text-right ${balance > 0 ? "text-destructive font-medium" : ""}`}>
                                {formatCurrency(balance)}
                                {overpaid > 0 && <div className="text-[10px] font-normal text-muted-foreground">Adv {formatCurrency(overpaid)}</div>}
                              </td>
                              <td className="px-2 py-1.5 text-center">{ageDays}</td>
                              <td className="px-2 py-1.5 text-center"><Badge variant="outline" className="text-[10px] px-1.5 py-0">{inv.status}</Badge></td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="font-semibold border-t">
                          <td className="px-2 py-1.5" colSpan={4}>Sub Total</td>
                          <td className="px-2 py-1.5 text-right">{formatCurrency(cust.totalBilled)}</td>
                          <td className="px-2 py-1.5 text-right text-success">{formatCurrency(cust.totalPaid)}</td>
                          <td className="px-2 py-1.5 text-right text-destructive">{formatCurrency(cust.outstanding)}</td>
                          <td colSpan={2}></td>
                        </tr>

                      </tfoot>
                    </table>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* Product Sale Detail (084, 085, 088, 235, 236, 203) */}
          {["084", "085", "088", "235", "236", "203"].includes(report.code) && (() => {
            // Build inventory lookup for category resolution
            const invById: Record<string, InventoryItem> = {};
            const invByName: Record<string, InventoryItem> = {};
            inventory.forEach(i => {
              invById[i.id] = i;
              invByName[normName(i.name)] = i;
            });
            const resolveInv = (item: { description: string; inventoryItemId?: string }): InventoryItem | undefined =>
              (item.inventoryItemId && invById[item.inventoryItemId]) || invByName[normName(item.description)];

            type Line = {
              key: string;
              name: string;
              category: string;
              productType: string;
              costPrice: number;
              qty: number;
              revenue: number;
              count: number;
              details: { invoiceNumber: string; documentNumber: string; date: string; customer: string; qty: number; rate: number; amount: number; costPrice: number }[];
            };
            const productMap: Record<string, Line> = {};
            const addProductSale = (
              inv: Invoice,
              invItem: InventoryItem | undefined,
              fallbackName: string,
              qty: number,
              rate: number,
              amount: number,
            ) => {
              const key = invItem?.id || `name:${normName(fallbackName) || "unknown"}`;
              const name = invItem?.name || fallbackName || "Unknown";
              const category = invItem?.category || "Uncategorized";
              const productType = (invItem?.productType as string | undefined) || "unknown";
              const costPrice = invItem ? getAvgCost(invItem) : 0;
              if (!productMap[key]) productMap[key] = { key, name, category, productType, costPrice, qty: 0, revenue: 0, count: 0, details: [] };
              productMap[key].qty += qty;
              productMap[key].revenue += amount;
              productMap[key].count += 1;
              productMap[key].details.push({
                invoiceNumber: inv.number,
                documentNumber: inv.documentNumber || "",
                date: inv.date,
                customer: inv.customer,
                qty,
                rate,
                amount,
                costPrice,
              });
            };

            uniqueInvoicesById(invoices.filter(countsAsSale)).forEach(inv => {
              // Date range filter (applies here so per-product report respects it)
              if (fromDate || toDate) {
                if (!inv.date) return;
                const d = new Date(inv.date);
                if (fromDate && d < new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate())) return;
                if (toDate && d > new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59)) return;
              }
              inv.items.forEach(item => {
                const invItem = resolveInv(item);
                if (invItem?.productType === "old-balance") return;

                // Report 085 follows the actual stock movement: bundles are shown as
                // their tracked components rather than as one top-level bundle line.
                if (report.code === "085") {
                  const lineQty = Number(item.qty) || 0;
                  const catalogComponents = invItem?.productType === "bundle" && invItem.bundleItems?.length
                    ? invItem.bundleItems.map(component => {
                        const override = item.bundleItemPrices?.find(saved => saved.itemId === component.itemId);
                        return {
                          itemId: component.itemId,
                          qty: override?.qty ?? component.qty ?? 1,
                          rate: override?.price ?? component.price,
                        };
                      })
                    : [];
                  const savedComponents = item.adhocLines?.length
                    ? item.adhocLines.map(component => ({ itemId: component.itemId, qty: component.qty, rate: component.rate }))
                    : (item.bundleItemPrices || []).map(component => ({ itemId: component.itemId, qty: component.qty ?? 1, rate: component.price }));
                  const components = savedComponents.length ? savedComponents : catalogComponents;

                  if (components.length) {
                    components.forEach(component => {
                      const componentItem = invById[component.itemId];
                      if (!componentItem) return;
                      const qty = (Number(component.qty) || 0) * lineQty;
                      const rate = Number(component.rate ?? componentItem.salePrice ?? 0) || 0;
                      addProductSale(inv, componentItem, componentItem.name, qty, rate, qty * rate);
                    });
                    return;
                  }
                }

                addProductSale(inv, invItem, item.description, Number(item.qty) || 0, Number(item.rate) || 0, Number(item.amount) || 0);
              });
            });

            // Report 085: only tracked stock products (exclude non-stock, bundle, old-balance, unknown)
            const allLines = report.code === "085"
              ? Object.values(productMap).filter(l => l.productType === "stock")
              : Object.values(productMap);
            const categories = Array.from(new Set(allLines.map(l => l.category))).sort();
            const productTypes = Array.from(new Set(allLines.map(l => l.productType))).sort();
            const prodTokens = tokenize(productSearch);

            // Product-type filter
            const typeFiltered = productTypeFilter === "all"
              ? allLines
              : allLines.filter(l => l.productType === productTypeFilter);

            // Category filter
            const catFiltered = categoryFilter === "all"
              ? typeFiltered
              : typeFiltered.filter(l => l.category === categoryFilter);

            // Product search filter
            const searchFiltered = catFiltered
              .map(product => {
                const details = product.details.filter(detail => matchCustomerTokens(
                  prodTokens, product.name, product.category, product.productType,
                  detail.customer, detail.invoiceNumber, detail.documentNumber,
                ));
                return { ...product, details, count: details.length,
                  qty: details.reduce((sum, detail) => sum + detail.qty, 0),
                  revenue: details.reduce((sum, detail) => sum + detail.amount, 0) };
              })
              .filter(product => product.details.length > 0)
              .sort((a, b) => b.revenue - a.revenue);

            // Report 236: group by category
            if (report.code === "236") {
              const catMap: Record<string, { category: string; qty: number; revenue: number; count: number; productCount: number }> = {};
              searchFiltered.forEach(l => {
                if (!catMap[l.category]) catMap[l.category] = { category: l.category, qty: 0, revenue: 0, count: 0, productCount: 0 };
                catMap[l.category].qty += l.qty;
                catMap[l.category].revenue += l.revenue;
                catMap[l.category].count += l.count;
                catMap[l.category].productCount += 1;
              });
              const rows = Object.values(catMap).sort((a, b) => b.revenue - a.revenue);
              return (
                <div className="bg-card rounded-lg border p-6">
                  <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                    <h2 className="text-lg font-semibold">
                      {categoryFilter === "all"
                        ? `Sales by Category (${rows.length})`
                        : viewMultiSelected && multiSelectedKeys.length > 0
                          ? `Combined Sales Detail (${multiSelectedKeys.length} products)`
                          : selectedProductKey !== "all"
                            ? `Sales Detail: ${searchFiltered.find(p => p.key === selectedProductKey)?.name || ""}`
                            : `${categoryFilter} — Products (${searchFiltered.length})`}
                    </h2>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                        <SelectTrigger className="h-9 w-full sm:w-44"><SelectValue placeholder="All categories" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All categories</SelectItem>
                          {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Select value={productTypeFilter} onValueChange={setProductTypeFilter}>
                        <SelectTrigger className="h-9 w-full sm:w-44"><SelectValue placeholder="All product types" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All product types</SelectItem>
                          {productTypes.map(t => (
                            <SelectItem key={t} value={t}>
                              {t === "non-stock" ? "Non-Stock" : t === "bundle" ? "Bundle" : t === "stock" ? "Stock" : "Unknown"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search product..."
                        className="h-9 w-full sm:w-56"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    {categoryFilter === "all" ? (
                      <table id="report-print-table" className="w-full text-sm">
                        <thead>
                          <tr className="border-b bg-muted/50">
                            <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                            <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Products</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Times Sold</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Qty</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Revenue</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r, idx) => (
                            <tr
                              key={r.category}
                              className="border-b last:border-0 hover:bg-muted/30 cursor-pointer"
                              onClick={() => setCategoryFilter(r.category)}
                              title="Click to view products in this category"
                            >
                              <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                              <td className="px-3 py-2 font-medium text-primary hover:underline">{r.category}</td>
                              <td className="px-3 py-2 text-right">{r.productCount}</td>
                              <td className="px-3 py-2 text-right">{r.count}</td>
                              <td className="px-3 py-2 text-right">{r.qty}</td>
                              <td className="px-3 py-2 text-right font-semibold">{formatCurrency(r.revenue)}</td>
                            </tr>
                          ))}
                          {rows.length === 0 && (
                            <tr><td colSpan={6} className="text-center py-6 text-muted-foreground">No sales in selected range.</td></tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 font-bold">
                            <td className="px-3 py-2" colSpan={2}>Total</td>
                            <td className="px-3 py-2 text-right">{rows.reduce((s, r) => s + r.productCount, 0)}</td>
                            <td className="px-3 py-2 text-right">{rows.reduce((s, r) => s + r.count, 0)}</td>
                            <td className="px-3 py-2 text-right">{rows.reduce((s, r) => s + r.qty, 0)}</td>
                            <td className="px-3 py-2 text-right">{formatCurrency(rows.reduce((s, r) => s + r.revenue, 0))}</td>
                          </tr>
                        </tfoot>

                      </table>
                    ) : (() => {
                      const singleSelected = selectedProductKey !== "all"
                        ? searchFiltered.find(p => p.key === selectedProductKey)
                        : null;
                      const multiSelected = viewMultiSelected
                        ? allLines.filter(p => multiSelectedKeys.includes(p.key))
                        : [];
                      const showCombined = viewMultiSelected && multiSelected.length > 0;

                      if (singleSelected || showCombined) {
                        const combinedDetails = showCombined
                          ? multiSelected.flatMap(p => p.details.map(d => ({ ...d, productName: p.name })))
                          : (singleSelected?.details || []).map(d => ({ ...d, productName: singleSelected!.name }));
                        const totalQty = showCombined
                          ? multiSelected.reduce((s, p) => s + p.qty, 0)
                          : (singleSelected?.qty || 0);
                        const totalRevenue = showCombined
                          ? multiSelected.reduce((s, p) => s + p.revenue, 0)
                          : (singleSelected?.revenue || 0);
                        const heading = showCombined
                          ? `Combined Sales Detail (${multiSelected.length} products)`
                          : `Total (${singleSelected!.name})`;
                        return (
                          <>
                            <div className="mb-3 flex items-center gap-2 flex-wrap">
                              <Button variant="outline" size="sm" onClick={() => { setSelectedProductKey("all"); setViewMultiSelected(false); }}>
                                <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to {categoryFilter}
                              </Button>
                              {showCombined && (
                                <span className="text-sm text-muted-foreground">
                                  {multiSelected.map(p => p.name).join(", ")}
                                </span>
                              )}
                            </div>
                            <table id="report-print-table" className="w-full text-sm">
                              <thead>
                                <tr className="border-b bg-muted/50">
                                  <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                                  {showCombined && (
                                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Product</th>
                                  )}
                                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc #</th>
                                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty</th>
                                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Rate</th>
                                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {combinedDetails
                                  .slice()
                                  .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                                  .map((d, i) => (
                                    <tr key={i} className="border-b last:border-0 hover:bg-muted/30">
                                      <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                                      {showCombined && (
                                        <td className="px-3 py-2 font-medium">{d.productName}</td>
                                      )}
                                      <td className="px-3 py-2 font-medium">{d.invoiceNumber}</td>
                                      <td className="px-3 py-2 text-muted-foreground">{d.documentNumber || "-"}</td>
                                      <td className="px-3 py-2 text-muted-foreground">{formatDate(d.date)}</td>
                                      <td className="px-3 py-2">{d.customer}</td>
                                      <td className="px-3 py-2 text-right">{d.qty}</td>
                                      <td className="px-3 py-2 text-right">{formatCurrency(d.rate)}</td>
                                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(d.amount)}</td>
                                    </tr>
                                  ))}
                                {combinedDetails.length === 0 && (
                                  <tr><td colSpan={showCombined ? 9 : 8} className="text-center py-6 text-muted-foreground">No sales for selected products.</td></tr>
                                )}
                              </tbody>
                              <tfoot>
                                <tr className="border-t-2 font-bold">
                                  <td className="px-3 py-2" colSpan={showCombined ? 6 : 5}>{heading}</td>
                                  <td className="px-3 py-2 text-right">{totalQty}</td>
                                  <td className="px-3 py-2 text-right"></td>
                                  <td className="px-3 py-2 text-right">{formatCurrency(totalRevenue)}</td>
                                </tr>
                              </tfoot>

                            </table>
                          </>
                        );
                      }
                      const allVisibleSelected = searchFiltered.length > 0 && searchFiltered.every(p => multiSelectedKeys.includes(p.key));
                      return (
                        <>
                          {multiSelectedKeys.length > 0 && (
                            <div className="mb-3 flex items-center gap-2 flex-wrap p-2 rounded-md bg-muted/40 border">
                              <span className="text-sm font-medium">{multiSelectedKeys.length} product(s) selected</span>
                              <Button size="sm" onClick={() => setViewMultiSelected(true)}>
                                View combined report
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => setMultiSelectedKeys([])}>
                                Clear
                              </Button>
                            </div>
                          )}
                          <table id="report-print-table" className="w-full text-sm">
                            <thead>
                              <tr className="border-b bg-muted/50">
                                <th className="px-3 py-2 w-8">
                                  <input
                                    type="checkbox"
                                    checked={allVisibleSelected}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setMultiSelectedKeys(prev => Array.from(new Set([...prev, ...searchFiltered.map(p => p.key)])));
                                      } else {
                                        const visible = new Set(searchFiltered.map(p => p.key));
                                        setMultiSelectedKeys(prev => prev.filter(k => !visible.has(k)));
                                      }
                                    }}
                                    aria-label="Select all"
                                  />
                                </th>
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Product</th>
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Times Sold</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Qty</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Revenue</th>
                              </tr>
                            </thead>
                            <tbody>
                              {searchFiltered.map((p, idx) => (
                                <tr
                                  key={p.key}
                                  className="border-b last:border-0 hover:bg-muted/30"
                                >
                                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={multiSelectedKeys.includes(p.key)}
                                      onChange={() => toggleMultiSelected(p.key)}
                                      aria-label={`Select ${p.name}`}
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                                  <td
                                    className="px-3 py-2 font-medium text-primary hover:underline cursor-pointer"
                                    onClick={() => setSelectedProductKey(p.key)}
                                    title="Click to view sales detail"
                                  >
                                    <HighlightText text={p.name} query={productSearch} />
                                  </td>
                                  <td className="px-3 py-2 text-muted-foreground">{p.category}</td>
                                  <td className="px-3 py-2 text-right">{p.count}</td>
                                  <td className="px-3 py-2 text-right">{p.qty}</td>
                                  <td className="px-3 py-2 text-right font-semibold">{formatCurrency(p.revenue)}</td>
                                </tr>
                              ))}
                              {searchFiltered.length === 0 && (
                                <tr><td colSpan={7} className="text-center py-6 text-muted-foreground">No products found.</td></tr>
                              )}
                            </tbody>
                            <tfoot>
                              <tr className="border-t-2 font-bold">
                                <td className="px-3 py-2" colSpan={4}>Total ({categoryFilter})</td>
                                <td className="px-3 py-2 text-right">{searchFiltered.reduce((s, p) => s + p.count, 0)}</td>
                                <td className="px-3 py-2 text-right">{searchFiltered.reduce((s, p) => s + p.qty, 0)}</td>
                                <td className="px-3 py-2 text-right">{formatCurrency(searchFiltered.reduce((s, p) => s + p.revenue, 0))}</td>
                              </tr>
                            </tfoot>

                          </table>
                        </>
                      );
                    })()}
                  </div>
                </div>
              );
            }

            // Selected product drilldown
            const selected = selectedProductKey !== "all" ? searchFiltered.find(p => p.key === selectedProductKey) : null;
            const multiSelected = viewMultiSelected
              ? allLines.filter(p => multiSelectedKeys.includes(p.key))
              : [];
            const showCombined = viewMultiSelected && multiSelected.length > 0 && !selected;
            const allVisibleSelected = searchFiltered.length > 0 && searchFiltered.every(p => multiSelectedKeys.includes(p.key));

            return (
              <div className="bg-card rounded-lg border p-6">
                <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                  <h2 className="text-lg font-semibold">
                    {selected
                      ? `Sales Detail: ${selected.name}`
                      : showCombined
                        ? `Combined Sales Detail (${multiSelected.length} products)`
                        : `${report.title} (${searchFiltered.length} products)`}
                  </h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); setSelectedProductKey("all"); }}>
                      <SelectTrigger className="h-9 w-full sm:w-48"><SelectValue placeholder="All categories" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All categories</SelectItem>
                        {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select value={selectedProductKey} onValueChange={setSelectedProductKey}>
                      <SelectTrigger className="h-9 w-full sm:w-64"><SelectValue placeholder="All products" /></SelectTrigger>
                      <SelectContent className="max-h-72">
                        <SelectItem value="all">All products</SelectItem>
                        {catFiltered
                          .slice()
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .map(p => <SelectItem key={p.key} value={p.key}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Search product..."
                      className="h-9 w-full sm:w-56"
                    />
                  </div>
                </div>

                {showCombined ? (
                  <div className="overflow-x-auto">
                    <div className="mb-3 flex items-center gap-2 flex-wrap">
                      <Button variant="outline" size="sm" onClick={() => { setViewMultiSelected(false); }}>
                        <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to list
                      </Button>
                      <span className="text-sm text-muted-foreground truncate max-w-full">
                        {multiSelected.map(p => p.name).join(", ")}
                      </span>
                    </div>
                    <table id="report-print-table" className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Product</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty</th>
                          {report.code === "085" && (
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cost Price</th>
                          )}
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Rate</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {multiSelected
                          .flatMap(p => p.details.map(d => ({ ...d, productName: p.name })))
                          .slice()
                          .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                          .map((d, i) => (
                            <tr key={i} className="border-b last:border-0 hover:bg-muted/30">
                              <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                              <td className="px-3 py-2 font-medium">{d.productName}</td>
                              <td className="px-3 py-2">{d.invoiceNumber}</td>
                              <td className="px-3 py-2 text-muted-foreground">{d.documentNumber || "-"}</td>
                              <td className="px-3 py-2 text-muted-foreground">{formatDate(d.date)}</td>
                              <td className="px-3 py-2">{d.customer}</td>
                              <td className="px-3 py-2 text-right">{d.qty}</td>
                              {report.code === "085" && (
                                <td className="px-3 py-2 text-right">{formatCurrency(d.costPrice)}</td>
                              )}
                              <td className="px-3 py-2 text-right">{formatCurrency(d.rate)}</td>
                              <td className="px-3 py-2 text-right font-semibold">{formatCurrency(d.amount)}</td>
                            </tr>
                          ))}
                        {multiSelected.every(p => p.details.length === 0) && (
                          <tr><td colSpan={report.code === "085" ? 10 : 9} className="text-center py-6 text-muted-foreground">No sales for selected products.</td></tr>
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 font-bold">
                          <td className="px-3 py-2" colSpan={6}>Total ({multiSelected.length} products)</td>
                          <td className="px-3 py-2 text-right">{multiSelected.reduce((s, p) => s + p.qty, 0)}</td>
                          {report.code === "085" && (
                            <td className="px-3 py-2 text-right">{formatCurrency(multiSelected.flatMap(p => p.details).reduce((s, d) => s + d.qty * d.costPrice, 0))}</td>
                          )}
                          <td className="px-3 py-2 text-right"></td>
                          <td className="px-3 py-2 text-right">{formatCurrency(multiSelected.reduce((s, p) => s + p.revenue, 0))}</td>
                        </tr>
                      </tfoot>

                    </table>
                  </div>
                ) : selected ? (
                  <div className="overflow-x-auto">
                    <table id="report-print-table" className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Doc #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty</th>
                          {report.code === "085" && (
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cost Price</th>
                          )}
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Rate</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.details
                          .slice()
                          .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                          .map((d, i) => (
                            <tr key={i} className="border-b last:border-0 hover:bg-muted/30">
                              <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                              <td className="px-3 py-2 font-medium">{d.invoiceNumber}</td>
                              <td className="px-3 py-2 text-muted-foreground">{d.documentNumber || "-"}</td>
                              <td className="px-3 py-2 text-muted-foreground">{formatDate(d.date)}</td>
                              <td className="px-3 py-2">{d.customer}</td>
                              <td className="px-3 py-2 text-right">{d.qty}</td>
                              {report.code === "085" && (
                                <td className="px-3 py-2 text-right">{formatCurrency(d.costPrice)}</td>
                              )}
                              <td className="px-3 py-2 text-right">{formatCurrency(d.rate)}</td>
                              <td className="px-3 py-2 text-right font-semibold">{formatCurrency(d.amount)}</td>
                            </tr>
                          ))}
                        {selected.details.length === 0 && (
                          <tr><td colSpan={report.code === "085" ? 9 : 8} className="text-center py-6 text-muted-foreground">No sales for this product.</td></tr>
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 font-bold">
                          <td className="px-3 py-2" colSpan={5}>Total ({selected.category})</td>
                          <td className="px-3 py-2 text-right">{selected.qty}</td>
                          {report.code === "085" && (
                            <td className="px-3 py-2 text-right">{formatCurrency(selected.details.reduce((s, d) => s + d.qty * d.costPrice, 0))}</td>
                          )}
                          <td className="px-3 py-2 text-right"></td>
                          <td className="px-3 py-2 text-right">{formatCurrency(selected.revenue)}</td>
                        </tr>
                      </tfoot>

                    </table>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    {multiSelectedKeys.length > 0 && (
                      <div className="mb-3 flex items-center gap-2 flex-wrap p-2 rounded-md bg-muted/40 border">
                        <span className="text-sm font-medium">{multiSelectedKeys.length} product(s) selected</span>
                        <Button size="sm" onClick={() => setViewMultiSelected(true)}>
                          View combined report
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setMultiSelectedKeys([])}>
                          Clear
                        </Button>
                      </div>
                    )}
                    <table id="report-print-table" className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="px-3 py-2 w-8">
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setMultiSelectedKeys(prev => Array.from(new Set([...prev, ...searchFiltered.map(p => p.key)])));
                                } else {
                                  const visible = new Set(searchFiltered.map(p => p.key));
                                  setMultiSelectedKeys(prev => prev.filter(k => !visible.has(k)));
                                }
                              }}
                              aria-label="Select all"
                            />
                          </th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Product</th>
                          <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Times Sold</th>
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Qty</th>
                          {report.code === "085" && (
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cost Price</th>
                          )}
                          <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {searchFiltered.map((p, idx) => (
                          <tr
                            key={p.key}
                            className="border-b last:border-0 hover:bg-muted/30"
                          >
                            <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={multiSelectedKeys.includes(p.key)}
                                onChange={() => toggleMultiSelected(p.key)}
                                aria-label={`Select ${p.name}`}
                              />
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                            <td
                              className="px-3 py-2 font-medium text-primary hover:underline cursor-pointer"
                              onClick={() => setSelectedProductKey(p.key)}
                              title="Click to view detail"
                            >
                              <HighlightText text={p.name} query={productSearch} />
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{p.category}</td>
                            <td className="px-3 py-2 text-right">{p.count}</td>
                            <td className="px-3 py-2 text-right">{p.qty}</td>
                            {report.code === "085" && (
                              <td className="px-3 py-2 text-right">{formatCurrency(p.costPrice)}</td>
                            )}
                            <td className="px-3 py-2 text-right font-semibold">{formatCurrency(p.revenue)}</td>
                          </tr>
                        ))}
                        {searchFiltered.length === 0 && (
                          <tr><td colSpan={report.code === "085" ? 8 : 7} className="text-center py-6 text-muted-foreground">No sales in selected range.</td></tr>
                        )}
                      </tbody>
                        <tfoot>
                        <tr className="border-t-2 font-bold">
                          <td className="px-3 py-2" colSpan={4}>Total</td>
                          <td className="px-3 py-2 text-right">{searchFiltered.reduce((s, p) => s + p.count, 0)}</td>
                          <td className="px-3 py-2 text-right">{searchFiltered.reduce((s, p) => s + p.qty, 0)}</td>
                          {report.code === "085" && (
                            <td className="px-3 py-2 text-right">{formatCurrency(searchFiltered.reduce((s, p) => s + p.qty * p.costPrice, 0))}</td>
                          )}
                          <td className="px-3 py-2 text-right">{formatCurrency(searchFiltered.reduce((s, p) => s + p.revenue, 0))}</td>
                        </tr>
                      </tfoot>

                    </table>
                  </div>
                )}

                {["084", "085", "088", "235", "236", "203"].includes(report.code) && (() => {
                  const all = Object.values(productMap);
                  const sumOf = (fn: (l: Line) => boolean) =>
                    all.filter(fn).reduce((s, l) => s + l.revenue, 0);
                  const stockRev = sumOf(l => l.productType === "stock");
                  const nonStockRev = sumOf(l => l.productType === "non-stock");
                  const bundleRev = sumOf(l => l.productType === "bundle");
                  const unknownRev = sumOf(l => l.productType !== "stock" && l.productType !== "non-stock" && l.productType !== "bundle");
                  const periodInvoices = uniqueInvoicesById(invoices.filter(i => inRange(i.date, fromDate, toDate)));
                  const netSales =
                    periodInvoices
                      .filter(i => !i.isReturn && i.status !== "returned" && countsAsSale(i))
                      .reduce((s, i) => s + saleAmount(i, inventory), 0) -
                    periodInvoices
                      .filter(i => i.isReturn || i.status === "returned")
                      .reduce((s, i) => s + Math.abs(saleAmount(i, inventory)), 0);
                  const reportTotal = stockRev + nonStockRev + bundleRev + unknownRev;
                  const diff = netSales - reportTotal;
                  const isReconciled = Math.abs(diff) < 1;
                  const components = [
                    { label: "Stock products", value: stockRev, color: "bg-primary" },
                    { label: "Non-stock / services", value: nonStockRev, color: "bg-sky-500" },
                    { label: "Bundles (not split)", value: bundleRev, color: "bg-violet-500" },
                    { label: "Unmatched / uncatalogued", value: unknownRev, color: "bg-amber-500" },
                  ].filter(c => Math.abs(c.value) > 0.005);
                  const maxComp = Math.max(1, ...components.map(c => Math.abs(c.value)));
                  return (
                    <div id="report-reconciliation-panel" className="mt-6 rounded-xl border bg-muted/20 overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b bg-card">
                        <div>
                          <h3 className="text-sm font-semibold">Reconciliation with Income Statement</h3>
                          <p className="text-xs text-muted-foreground">
                            {formatDate(fromDate)} — {formatDate(toDate)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                            isReconciled
                              ? "bg-success/10 text-success border-success/30"
                              : "bg-amber-500/10 text-amber-600 border-amber-500/30"
                          }`}
                        >
                          {isReconciled ? "Reconciled" : `Variance ${formatCurrency(diff)}`}
                        </span>
                      </div>

                      <div className="grid gap-3 p-4 sm:grid-cols-3">
                        {[
                          { label: "This report total", value: reportTotal },
                          { label: "Adjustments (discount / tax / rounding)", value: diff },
                          { label: "Net sales (Income Statement)", value: netSales },
                        ].map((c, i) => (
                          <div key={c.label} className="rounded-lg border bg-card px-3 py-2.5">
                            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{c.label}</p>
                            <p className={`text-base font-bold ${i === 1 && !isReconciled ? "text-amber-600" : ""}`}>
                              {formatCurrency(c.value)}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="px-4 pb-4 space-y-2">
                        {components.map((c) => (
                          <div key={c.label} className="text-sm">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-muted-foreground">{c.label}</span>
                              <span className="font-medium tabular-nums">{formatCurrency(c.value)}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                              <div
                                className={`h-full rounded-full ${c.color}`}
                                style={{ width: `${Math.min(100, (Math.abs(c.value) / maxComp) * 100)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                        {components.length === 0 && (
                          <p className="text-sm text-muted-foreground">No revenue lines in the selected range.</p>
                        )}
                        <div className="flex items-center justify-between pt-2 mt-1 border-t text-sm font-semibold">
                          <span>Total line revenue (this report)</span>
                          <span className="tabular-nums">{formatCurrency(reportTotal)}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Rounding, discounts & sales tax adjustment</span>
                          <span className={`tabular-nums ${isReconciled ? "" : "text-amber-600 font-medium"}`}>{formatCurrency(diff)}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm font-bold border-t pt-2">
                          <span>Net sales (Income Statement)</span>
                          <span className="tabular-nums">{formatCurrency(netSales)}</span>
                        </div>
                      </div>

                      <p className="text-xs text-muted-foreground px-4 pb-4">
                        {report.code === "085"
                          ? "This report counts only tracked stock products; the Income Statement counts full invoice values (excluding old balance and returns), so the lines above explain the difference."
                          : "This report totals raw invoice line amounts (before invoice-level discount and tax adjustments); the Income Statement uses full invoice values excluding old balance and returns, so the adjustment line explains the difference."}
                      </p>
                    </div>
                  );
                })()}

              </div>

            );
          })()}

          {/* Payment Receipts Summary (063) */}
          {report.code === "063" && (() => {
            const rTokens = tokenize(receiptSearch);
          const filteredReceipts = receipts.filter(r =>
            inRange(r.date, fromDate, toDate) &&
            matchCustomerTokens(rTokens, r.number, r.customer, r.invoiceNumber, r.paymentMethod)
          );
            return (
            <div className="bg-card rounded-lg border p-6">
              <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
                <h2 className="text-lg font-semibold">Payment Receipts ({filteredReceipts.length})</h2>
                <Input
                  value={receiptSearch}
                  onChange={(e) => setReceiptSearch(e.target.value)}
                  placeholder="Search receipt / customer / invoice..."
                  className="h-9 w-full sm:w-72"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground">Receipt #</th>
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground">Customer</th>
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice</th>
                      <th className="text-left px-3 py-2 font-medium text-muted-foreground">Account</th>
                      <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReceipts.map((r, idx) => (
                      <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium"><HighlightText text={r.number} query={receiptSearch} /></td>
                        <td className="px-3 py-2"><HighlightText text={r.customer} query={receiptSearch} /></td>
                        <td className="px-3 py-2 text-muted-foreground">{formatDate(r.date)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{r.invoiceNumber}</td>
                        <td className="px-3 py-2">{r.paymentMethod}</td>
                        <td className="px-3 py-2 text-right font-semibold text-success">{formatCurrency(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 font-bold">
                      <td className="px-3 py-2" colSpan={6}>Total Received</td>
                      <td className="px-3 py-2 text-right text-success">{formatCurrency(filteredReceipts.reduce((s, r) => s + r.amount, 0))}</td>
                    </tr>
                  </tfoot>

                </table>
              </div>
            </div>
            );
          })()}
        </div>
      )}

      {/* Purchase Reports */}
      {["040", "041", "042", "043", "090", "091", "210", "211", "272"].includes(report.code) && (() => {
        const paymentsForBill = (bill: Bill) => purchasePayments
          .filter(payment => normName(payment.supplier) === normName(bill.supplier) && normName(payment.billNumber) === normName(bill.number))
          .reduce((sum, payment) => sum + (payment.amount || 0), 0);
        const sourceBills = bills.filter(bill => inRange(bill.date, fromDate, toDate));
        const visibleBills = report.code === "043"
          ? sourceBills.filter(bill => Math.max(0, bill.amount - paymentsForBill(bill)) > 0)
          : sourceBills;
        const productReport = ["090", "091"].includes(report.code);
        if (productReport) {
          const products = new Map<string, { name: string; qty: number; amount: number; transactions: number }>();
          const purchaseDocs = purchaseOrders.filter(order => inRange(order.date, fromDate, toDate));
          purchaseDocs.forEach(order => (order.items || []).forEach(item => {
            const key = normName(item.description) || item.inventoryItemId || "unknown";
            const row = products.get(key) || { name: item.description || "Unknown", qty: 0, amount: 0, transactions: 0 };
            row.qty += Number(item.qty) || 0;
            row.amount += Number(item.amount) || (Number(item.qty) || 0) * (Number(item.rate) || 0);
            row.transactions += 1;
            products.set(key, row);
          }));
          const rows = Array.from(products.values()).sort((a, b) => b.amount - a.amount);
          return <div className="bg-card rounded-lg border p-6 overflow-x-auto">
            <h2 className="text-lg font-semibold mb-4">{report.title} ({rows.length} products)</h2>
            <table id="report-print-table" className="w-full text-sm">
              <thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Product</th><th className="text-right px-3 py-2">Transactions</th><th className="text-right px-3 py-2">Qty Purchased</th><th className="text-right px-3 py-2">Amount</th></tr></thead>
              <tbody>{rows.map((row, index) => <tr key={row.name} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2 font-medium">{row.name}</td><td className="px-3 py-2 text-right">{row.transactions}</td><td className="px-3 py-2 text-right">{row.qty}</td><td className="px-3 py-2 text-right font-semibold">{formatCurrency(row.amount)}</td></tr>)}</tbody>
              <tfoot><tr className="border-t-2 font-bold"><td className="px-3 py-2" colSpan={2}>Total</td><td className="px-3 py-2 text-right">{rows.reduce((s, row) => s + row.transactions, 0)}</td><td className="px-3 py-2 text-right">{rows.reduce((s, row) => s + row.qty, 0)}</td><td className="px-3 py-2 text-right">{formatCurrency(rows.reduce((s, row) => s + row.amount, 0))}</td></tr></tfoot>
            </table>
          </div>;
        }
        return <div className="bg-card rounded-lg border p-6 overflow-x-auto">
          <h2 className="text-lg font-semibold mb-4">{report.title} ({visibleBills.length} bills)</h2>
          <table id="report-print-table" className="w-full text-sm">
            <thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Bill #</th><th className="text-left px-3 py-2">Date</th><th className="text-left px-3 py-2">Supplier</th><th className="text-left px-3 py-2">Due Date</th><th className="text-right px-3 py-2">Total</th><th className="text-right px-3 py-2">Paid</th><th className="text-right px-3 py-2">Balance</th></tr></thead>
            <tbody>{visibleBills.map((bill, index) => { const paid = paymentsForBill(bill); const balance = Math.max(0, bill.amount - paid); return <tr key={bill.id} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2 font-medium">{bill.number}</td><td className="px-3 py-2">{formatDate(bill.date)}</td><td className="px-3 py-2">{bill.supplier}</td><td className="px-3 py-2">{formatDate(bill.dueDate)}</td><td className="px-3 py-2 text-right">{formatCurrency(bill.amount)}</td><td className="px-3 py-2 text-right text-success">{formatCurrency(paid)}</td><td className="px-3 py-2 text-right font-semibold">{formatCurrency(balance)}</td></tr>; })}</tbody>
            <tfoot><tr className="border-t-2 font-bold"><td className="px-3 py-2" colSpan={5}>Total</td><td className="px-3 py-2 text-right">{formatCurrency(visibleBills.reduce((s, bill) => s + bill.amount, 0))}</td><td className="px-3 py-2 text-right">{formatCurrency(visibleBills.reduce((s, bill) => s + paymentsForBill(bill), 0))}</td><td className="px-3 py-2 text-right">{formatCurrency(visibleBills.reduce((s, bill) => s + Math.max(0, bill.amount - paymentsForBill(bill)), 0))}</td></tr></tfoot>
          </table>
        </div>;
      })()}

      {/* Inventory chart Reports - Category-wise stock data */}
      {/* Inventory Transactions Summary By Product (366) */}
      {report.code === "366" && (() => {
        const map: Record<string, { name: string; qtyOut: number; revenue: number; count: number }> = {};
        invoices.filter(countsAsSale).forEach(inv => {
          if (inv.date) {
            const d = new Date(inv.date);
            if (!inRange(inv.date, fromDate, toDate)) return;
          }
          inv.items.forEach((it: any) => {
            const key = it.description || "Unknown";
            if (!map[key]) map[key] = { name: key, qtyOut: 0, revenue: 0, count: 0 };
            map[key].qtyOut += it.qty || 0;
            map[key].revenue += it.amount || 0;
            map[key].count += 1;
          });
        });
        const txnTokens = tokenize(txnSearch);
        const rows = Object.values(map)
          .filter(p => matchesTokens(txnTokens, p.name))
          .sort((a, b) => b.qtyOut - a.qtyOut);
        return (
          <div className="bg-card rounded-lg border p-6">
            <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
              <h2 className="text-lg font-semibold">Inventory Transactions Summary By Product ({rows.length})</h2>
              <Input
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                placeholder="Search product..."
                className="h-9 w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
              <table id="report-print-table" className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Product</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Transactions</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty Out</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p, idx) => (
                    <tr key={p.name} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                      <td className="px-3 py-2 font-medium"><HighlightText text={p.name} query={txnSearch} /></td>
                      <td className="px-3 py-2 text-right">{p.count}</td>
                      <td className="px-3 py-2 text-right font-semibold">{p.qtyOut}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(p.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-bold">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 text-right">{rows.reduce((s, p) => s + p.count, 0)}</td>
                    <td className="px-3 py-2 text-right">{rows.reduce((s, p) => s + p.qtyOut, 0)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(rows.reduce((s, p) => s + p.revenue, 0))}</td>
                  </tr>
                </tfoot>

              </table>
            </div>
          </div>
        );
      })()}

      {report.code === "180" && (() => {
        const rows = stockAdjustments.filter(adjustment => inRange(adjustment.date, fromDate, toDate));
        return <div className="bg-card rounded-lg border p-6 overflow-x-auto">
          <h2 className="text-lg font-semibold mb-4">Stock Adjustment Detail ({rows.length})</h2>
          <table id="report-print-table" className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Date</th><th className="text-left px-3 py-2">Product</th><th className="text-left px-3 py-2">Type</th><th className="text-right px-3 py-2">Qty</th><th className="text-left px-3 py-2">Reason</th><th className="text-left px-3 py-2">Note</th></tr></thead><tbody>{rows.map((row, index) => <tr key={row.id} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2">{formatDate(row.date)}</td><td className="px-3 py-2 font-medium">{row.itemName}</td><td className="px-3 py-2 capitalize">{row.type}</td><td className="px-3 py-2 text-right">{row.type === "decrease" ? -Math.abs(row.qty) : Math.abs(row.qty)}</td><td className="px-3 py-2">{row.reason}</td><td className="px-3 py-2">{row.note || "—"}</td></tr>)}</tbody></table>
        </div>;
      })()}

      {["173", "230", "231", "232"].includes(report.code) && (() => {
        // Build category-wise stock data from actual inventory
        const categoryData: Record<string, { qty: number; value: number; items: number }> = {};
        inventory.forEach(item => {
          const cat = item.category || "Uncategorized";
          if (!categoryData[cat]) categoryData[cat] = { qty: 0, value: 0, items: 0 };
          categoryData[cat].qty += item.qty;
          categoryData[cat].value += item.qty * item.costPrice;
          categoryData[cat].items += 1;
        });
        const chartData = Object.entries(categoryData).map(([name, d]) => ({ name, qty: d.qty, value: d.value, items: d.items }));
        const totalQty = inventory.reduce((s, i) => s + i.qty, 0);
        const totalValue = inventory.reduce((s, i) => s + i.qty * i.costPrice, 0);

        return (
          <div className="space-y-6">
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="bg-card border rounded-lg p-4">
                <p className="text-sm text-muted-foreground">Total Products</p>
                <p className="text-2xl font-bold">{inventory.length}</p>
              </div>
              <div className="bg-card border rounded-lg p-4">
                <p className="text-sm text-muted-foreground">Total Stock Qty</p>
                <p className="text-2xl font-bold">{totalQty}</p>
              </div>
              <div className="bg-card border rounded-lg p-4">
                <p className="text-sm text-muted-foreground">Total Stock Value</p>
                <p className="text-2xl font-bold text-primary">{formatCurrency(totalValue)}</p>
              </div>
              <div className="bg-card border rounded-lg p-4">
                <p className="text-sm text-muted-foreground">Categories</p>
                <p className="text-2xl font-bold">{chartData.length}</p>
              </div>
            </div>

            {/* Category Chart */}
            <div className="bg-card rounded-lg border p-6">
              <h2 className="text-lg font-semibold mb-4">Stock by Category</h2>
              {chartData.length === 0 ? (
                <p className="text-muted-foreground text-sm text-center py-8">No inventory data. Add products to see stock reports.</p>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 11 }} />
                    <YAxis stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                    <Tooltip contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
                    <Legend />
                    <Bar dataKey="qty" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} name="Quantity" />
                    <Bar dataKey="items" fill="hsl(var(--accent-foreground))" radius={[4, 4, 0, 0]} name="Products" opacity={0.5} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Category Table */}
            {chartData.length > 0 && (
              <div className="bg-card rounded-lg border p-6">
                <h2 className="text-lg font-semibold mb-4">Category-wise Stock Detail</h2>
                <div className="overflow-x-auto">
                  <table id="report-print-table" className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Products</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Qty</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Stock Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chartData.map((cat, idx) => (
                        <tr key={cat.name} className="border-b last:border-0 hover:bg-muted/30">
                          <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium">{cat.name}</td>
                          <td className="px-3 py-2 text-right">{cat.items}</td>
                          <td className="px-3 py-2 text-right font-semibold">{cat.qty}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(cat.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 font-bold">
                        <td className="px-3 py-2" colSpan={2}>Total</td>
                        <td className="px-3 py-2 text-right">{inventory.length}</td>
                        <td className="px-3 py-2 text-right">{totalQty}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(totalValue)}</td>
                      </tr>
                    </tfoot>

                  </table>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {report.code === "030" && (salesDetailData.error ? <div role="alert" className="rounded-lg border p-6">Could not load complete sales data. No totals or exports are available.<Button variant="outline" className="ml-3" onClick={() => salesDetailData.refetch()}>Retry</Button></div> : !salesDetailData.data || salesDetailData.isFetching ? <p role="status">Loading complete sales detail…</p> : <CustomerSalesDetail invoices={salesDetailData.data.invoices} customers={salesDetailData.data.customers} inventory={salesDetailData.data.inventory} from={fromDate} to={toDate} />)}

      {/* Tax reports */}
      {report.code === "103" && <CNICSalesReport invoices={invoices} customers={customers} inventory={inventory} from={fromDate} to={toDate} />}
      {["100", "101", "102"].includes(report.code) && (() => {
        const salesRows = uniqueInvoicesById(invoices.filter(invoice => countsAsSale(invoice) && inRange(invoice.date, fromDate, toDate)));
        const purchaseRows = bills.filter(bill => inRange(bill.date, fromDate, toDate));
        const rows = report.code === "100"
          ? salesRows.map(invoice => ({ id: invoice.id, number: invoice.number, date: invoice.date, party: invoice.customer, amount: invoice.amount, tax: invoice.tax || 0, type: "Sales" }))
          : report.code === "101"
            ? purchaseRows.map(bill => ({ id: bill.id, number: bill.number, date: bill.date, party: bill.supplier, amount: bill.amount, tax: bill.tax || 0, type: "Purchase" }))
            : [
                ...salesRows.map(invoice => ({ id: invoice.id, number: invoice.number, date: invoice.date, party: invoice.customer, amount: invoice.amount, tax: invoice.tax || 0, type: "Sales" })),
                ...purchaseRows.map(bill => ({ id: bill.id, number: bill.number, date: bill.date, party: bill.supplier, amount: bill.amount, tax: -(bill.tax || 0), type: "Purchase" })),
              ];
        return <div className="bg-card rounded-lg border p-6 overflow-x-auto">
          <h2 className="text-lg font-semibold mb-4">{report.title} ({rows.length} records)</h2>
          <table id="report-print-table" className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="text-left px-3 py-2">Sr #</th><th className="text-left px-3 py-2">Type</th><th className="text-left px-3 py-2">Document #</th><th className="text-left px-3 py-2">Date</th><th className="text-left px-3 py-2">Customer / Supplier</th><th className="text-right px-3 py-2">Document Total</th><th className="text-right px-3 py-2">Tax</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.type}-${row.id}`} className="border-b"><td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2">{row.type}</td><td className="px-3 py-2 font-medium">{row.number}</td><td className="px-3 py-2">{formatDate(row.date)}</td><td className="px-3 py-2">{row.party}</td><td className="px-3 py-2 text-right">{formatCurrency(row.amount)}</td><td className="px-3 py-2 text-right font-semibold">{formatCurrency(row.tax)}</td></tr>)}</tbody><tfoot><tr className="border-t-2 font-bold"><td className="px-3 py-2" colSpan={5}>Total</td><td className="px-3 py-2 text-right">{formatCurrency(rows.reduce((sum, row) => sum + row.amount, 0))}</td><td className="px-3 py-2 text-right">{formatCurrency(rows.reduce((sum, row) => sum + row.tax, 0))}</td></tr></tfoot></table>
        </div>;
      })()}

      {/* Expenses by Nominal Account — 258 */}
      {report.code === "258" && (() => {
        const periodExpenses = expenses.filter(e => inRange(e.date, fromDate, toDate));
        const accountOf = (e: Expense) => (e.nominalAccount || "").trim() || "Unallocated (No Nominal Account)";
        const accList = Array.from(new Set(periodExpenses.map(accountOf))).sort((a, b) => a.localeCompare(b));
        const methodList = Array.from(new Set(periodExpenses.map(e => (e.paymentMethod || "").trim()).filter(Boolean))).sort();
        const categoryList = Array.from(new Set(periodExpenses.map(e => (e.category || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
        const tokens = tokenize(nominalSearch);

        const visible = periodExpenses
          .filter(e => nominalAccountFilter === "all" || accountOf(e) === nominalAccountFilter)
          .filter(e => nominalCategory === "all" || (e.category || "").trim() === nominalCategory)
          .filter(e => nominalPayMethod === "all" || (e.paymentMethod || "") === nominalPayMethod)
          .filter(e => matchesTokens(tokens, accountOf(e), e.description || "", e.category || "", e.paymentMethod || "", e.date || ""))
          .sort((a, b) => accountOf(a).localeCompare(accountOf(b)) || (a.date || "").localeCompare(b.date || ""));

        const grandTotal = visible.reduce((s, e) => s + (Number(e.amount) || 0), 0);

        const groupMap = new Map<string, { total: number; count: number; lines: Expense[]; cats: Map<string, number> }>();
        for (const e of visible) {
          const key = accountOf(e);
          if (!groupMap.has(key)) groupMap.set(key, { total: 0, count: 0, lines: [], cats: new Map() });
          const g = groupMap.get(key)!;
          g.total += Number(e.amount) || 0;
          g.count += 1;
          g.lines.push(e);
          const c = (e.category || "Other").trim();
          g.cats.set(c, (g.cats.get(c) || 0) + (Number(e.amount) || 0));
        }
        const groups = Array.from(groupMap.entries())
          .map(([account, g]) => ({ account, ...g, pct: grandTotal > 0 ? (g.total / grandTotal) * 100 : 0 }))
          .sort((a, b) => b.total - a.total);

        const unallocated = groups.find(g => g.account.startsWith("Unallocated"));

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: "Total Expenses", value: formatCurrency(grandTotal), cls: "text-destructive" },
                { label: "Nominal Accounts Used", value: String(groups.filter(g => !g.account.startsWith("Unallocated")).length), cls: "" },
                { label: "Entries", value: String(visible.length), cls: "" },
                { label: "Unallocated", value: formatCurrency(unallocated?.total || 0), cls: unallocated ? "text-warning" : "text-success" },
              ].map(k => (
                <div key={k.label} className="bg-card rounded-lg border p-4">
                  <p className="text-xs text-muted-foreground">{k.label}</p>
                  <p className={`text-xl font-bold mt-1 ${k.cls}`}>{k.value}</p>
                </div>
              ))}
            </div>

            <div className="bg-card rounded-lg border p-6">
              <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                <h2 className="text-lg font-semibold">Expenses by Nominal Account — {dateRange}</h2>
                <div className="flex items-center gap-2 flex-wrap">
                  <Input value={nominalSearch} onChange={(e) => setNominalSearch(e.target.value)} placeholder="Search account, description, category…" className="h-9 w-full sm:w-64" />
                  <Select value={nominalAccountFilter} onValueChange={setNominalAccountFilter}>
                    <SelectTrigger className="h-9 text-xs w-56"><SelectValue placeholder="Nominal account" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Nominal Accounts</SelectItem>
                      {accList.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={nominalCategory} onValueChange={setNominalCategory}>
                    <SelectTrigger className="h-9 text-xs w-44"><SelectValue placeholder="Category" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Categories</SelectItem>
                      {categoryList.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={nominalPayMethod} onValueChange={setNominalPayMethod}>
                    <SelectTrigger className="h-9 text-xs w-40"><SelectValue placeholder="Payment" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Payments</SelectItem>
                      {methodList.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={nominalView} onValueChange={(v) => setNominalView(v as "summary" | "detail")}>
                    <SelectTrigger className="h-9 text-xs w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="summary">Summary</SelectItem>
                      <SelectItem value="detail">Detailed</SelectItem>
                    </SelectContent>
                  </Select>
                  {(nominalSearch || nominalAccountFilter !== "all" || nominalPayMethod !== "all" || nominalCategory !== "all") && (
                    <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setNominalSearch(""); setNominalAccountFilter("all"); setNominalPayMethod("all"); setNominalCategory("all"); }}>Reset</Button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                {nominalView === "summary" ? (
                  <table id="report-print-table" className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Nominal Account</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Categories</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Entries</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">% of Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.length === 0 ? (
                        <tr><td colSpan={6} className="text-center py-6 text-muted-foreground">No expenses in this range.</td></tr>
                      ) : groups.map((g, i) => (
                        <tr key={g.account} className="border-b last:border-0 hover:bg-muted/30">
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-2 font-medium"><HighlightText text={g.account} query={nominalSearch} /></td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{Array.from(g.cats.keys()).slice(0, 4).join(", ")}{g.cats.size > 4 ? ` +${g.cats.size - 4}` : ""}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{g.count}</td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCurrency(g.total)}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{g.pct.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                    {groups.length > 0 && (
                      <tfoot>
                        <tr className="border-t-2 font-bold bg-muted/30">
                          <td className="px-3 py-2" colSpan={3}>Total ({groups.length} accounts)</td>
                          <td className="px-3 py-2 text-right">{visible.length}</td>
                          <td className="px-3 py-2 text-right text-destructive">{formatCurrency(grandTotal)}</td>
                          <td className="px-3 py-2 text-right">100.00%</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                ) : (
                  <table id="report-print-table" className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Nominal Account</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Description</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Payment</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.length === 0 ? (
                        <tr><td colSpan={7} className="text-center py-6 text-muted-foreground">No expenses in this range.</td></tr>
                      ) : visible.map((e, i) => (
                        <tr key={e.id} className="border-b last:border-0 hover:bg-muted/30">
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-2"><HighlightText text={accountOf(e)} query={nominalSearch} /></td>
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{formatDate(e.date)}</td>
                          <td className="px-3 py-2"><HighlightText text={e.description || "—"} query={nominalSearch} /></td>
                          <td className="px-3 py-2 text-muted-foreground">{e.category || "—"}</td>
                          <td className="px-3 py-2 text-muted-foreground">{e.paymentMethod || "—"}</td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCurrency(Number(e.amount) || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {visible.length > 0 && (
                      <tfoot>
                        <tr className="border-t-2 font-bold bg-muted/30">
                          <td className="px-3 py-2" colSpan={6}>Total ({visible.length} entries)</td>
                          <td className="px-3 py-2 text-right text-destructive">{formatCurrency(grandTotal)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Reports without dedicated source tables use the shared trend view, never fabricated rows. */}
      {["050", "051", "052", "062", "135", "244", "381", "383", "241", "242"].includes(report.code) && (
        <div className="bg-card rounded-lg border p-6">
          <h2 className="text-lg font-semibold mb-4">Summary</h2>
          {filteredData.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-8">No data available.</p>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={filteredData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                <YAxis stroke="hsl(var(--muted-foreground))" tick={{ fontSize: 12 }} />
                <Tooltip contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
                <Legend />
                <Line type="monotone" dataKey="sales" stroke="hsl(var(--primary))" strokeWidth={2} name="Revenue" />
                <Line type="monotone" dataKey="expenses" stroke="hsl(var(--destructive))" strokeWidth={2} name="Expenses" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      )}

      {/* Assets Reports */}
      {["A01", "A02", "A03"].includes(report.code) && (
        <div className="bg-card rounded-lg border p-6">
          <h2 className="text-lg font-semibold mb-4">{report.title} ({assets.length} assets)</h2>
          {assets.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-8">No assets recorded. Add assets from the Assets page.</p>
          ) : report.code === "A03" ? (
            // Valuation Summary by category
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="bg-muted/30 border rounded-lg p-4">
                  <p className="text-sm text-muted-foreground">Total Assets</p>
                  <p className="text-2xl font-bold">{assets.length}</p>
                </div>
                <div className="bg-muted/30 border rounded-lg p-4">
                  <p className="text-sm text-muted-foreground">Total Value</p>
                  <p className="text-2xl font-bold text-primary">{formatCurrency(assets.reduce((s, a) => s + a.value, 0))}</p>
                </div>
                <div className="bg-muted/30 border rounded-lg p-4">
                  <p className="text-sm text-muted-foreground">Categories</p>
                  <p className="text-2xl font-bold">{new Set(assets.map(a => a.category)).size}</p>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Count</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Value</th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">Avg Value</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(new Set(assets.map(a => a.category))).map((cat, idx) => {
                    const catAssets = assets.filter(a => a.category === cat);
                    const total = catAssets.reduce((s, a) => s + a.value, 0);
                    return (
                      <tr key={cat} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium">{cat}</td>
                        <td className="px-3 py-2 text-right">{catAssets.length}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatCurrency(total)}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">{formatCurrency(total / catAssets.length)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-bold">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 text-right">{assets.length}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(assets.reduce((s, a) => s + a.value, 0))}</td>
                    <td></td>
                  </tr>
                </tfoot>

              </table>
            </div>
          ) : report.code === "A02" ? (
            // By Category grouping
            <div className="space-y-4">
              {Array.from(new Set(assets.map(a => a.category))).map(cat => (
                <div key={cat}>
                  <h3 className="font-semibold text-sm mb-2 text-muted-foreground uppercase tracking-wide">{cat}</h3>
                  <table className="w-full text-sm mb-2">
                    <thead>
                      <tr className="border-b bg-muted/30">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Asset</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Value</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Condition</th>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Purchase Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assets.filter(a => a.category === cat).map((a, idx) => (
                        <tr key={a.id} className="border-b last:border-0 hover:bg-muted/30">
                          <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium">{a.name}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(a.value)}</td>
                          <td className="px-3 py-2 capitalize text-muted-foreground">{a.condition}</td>
                          <td className="px-3 py-2 text-muted-foreground">{a.purchaseDate}</td>
                        </tr>
                      ))}
                    </tbody>

                  </table>
                </div>
              ))}
            </div>
          ) : (
            // A01 - Full Assets List
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">Sr #</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Asset</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Category</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Value</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Condition</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Purchased From</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Date</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Serial No.</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a, idx) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                    <td className="px-3 py-2 font-medium">{a.name}</td>
                    <td className="px-3 py-2 text-muted-foreground">{a.category}</td>
                    <td className="px-3 py-2 text-right font-semibold">{formatCurrency(a.value)}</td>
                    <td className="px-3 py-2 capitalize text-muted-foreground">{a.condition}</td>
                    <td className="px-3 py-2 text-muted-foreground">{a.purchaseFrom || "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{a.purchaseDate}</td>
                    <td className="px-3 py-2 text-muted-foreground">{a.serialNumber || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-bold">
                  <td className="px-3 py-2" colSpan={3}>Total</td>
                  <td className="px-3 py-2 text-right">{formatCurrency(assets.reduce((s, a) => s + a.value, 0))}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>

            </table>
          )}
        </div>
      )}
    </div>
  );
}

// --- Main Reports Page ---
export default function Reports() {
  const [activeReport, setActiveReport] = useState<Report | null>(() => readOpenReport());
  const [generalTab, setGeneralTab] = useState("Favourites");
  const [analyticalTab, setAnalyticalTab] = useState("Favourites");
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<string[]>([
    "028", "029", "034", "037", "084", "085", "088", "235", "236",
    "078", "080", "082", "083", "148", "149", "180",
    "121", "123", "125", "127", "130", "129", "135", "258", "307", "381", "383",
    "272",
  ]);

  useEffect(() => {
    try {
      if (activeReport) sessionStorage.setItem(OPEN_REPORT_KEY, activeReport.code);
      else sessionStorage.removeItem(OPEN_REPORT_KEY);
    } catch {
      /* best-effort browser-tab recovery */
    }
  }, [activeReport]);

  // Read real data from cloud
  const { data: invoices, upsert: updateInvoice } = useInvoicesCloud();
  const { data: rawExpenses } = useExpensesCloud();
  const { data: bills } = useBillsCloud();
  // Customer discounts count as expenses (Sales Discount) across all reports.
  const expenses = useMemo(
    () => [...rawExpenses, ...buildDiscountExpenses(invoices)] as typeof rawExpenses,
    [rawExpenses, invoices]
  );
  const { data: rawInventory } = useInventoryCloud();
  // Only main inventory in reports; merge legacy duplicates without losing stock.
  const inventory = useMemo(() => {
    const mainOnly = (rawInventory as any[]).filter((i: any) => (i.location || "main") === "main");
    const byKey = new Map<string, any[]>();
    for (const it of mainOnly) {
      const key = ((it as any).uniqueCode || it.sku || it.name || it.id).toString().trim().toLowerCase();
      byKey.set(key, [...(byKey.get(key) || []), it]);
    }
    return Array.from(byKey.values()).map(group => {
      if (group.length === 1) return group[0];
      const base = group[0];
      const qty = group.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      const positiveQty = group.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
      const costValue = group.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * (Number(item.costPrice) || 0), 0);
      return {
        ...base,
        qty,
        costPrice: positiveQty > 0 ? costValue / positiveQty : Number(base.costPrice) || 0,
        reorderLevel: Math.max(...group.map(item => Number(item.reorderLevel) || 0)),
      };
    }) as typeof rawInventory;
  }, [rawInventory]);
  const { data: accounts } = useAccountsCloud();
  const { data: ledger } = useLedgerEntriesCloud();
  const [assets] = useLocalStorage<CompanyAsset[]>("cb-company-assets", []);

  // Read additional data
  const { data: customers } = useCustomersCloud();
  const { data: receipts } = useReceiptsCloud();
  const { data: salesOrders } = useSalesOrdersCloud();
  const { data: purchaseOrders } = usePurchaseOrdersCloud();
  const { data: purchasePayments } = usePurchasePaymentsCloud();
  const { data: stockAdjustments } = useStockAdjustmentsCloud();

  // Build monthly data from real data
  const monthlySales = useMemo(() => buildMonthlyData(invoices, expenses, bills, inventory), [invoices, expenses, bills, inventory]);

  // Build expense breakdown by category
  const expenseBreakdown = useMemo(() => {
    const catMap: Record<string, number> = {};
    const colors = ["hsl(0, 72%, 51%)", "hsl(217, 71%, 45%)", "hsl(38, 92%, 50%)", "hsl(142, 71%, 45%)", "hsl(270, 60%, 50%)", "hsl(215, 16%, 47%)", "hsl(160, 60%, 45%)"];
    expenses.forEach(e => { catMap[e.category] = (catMap[e.category] || 0) + e.amount; });
    return Object.entries(catMap).map(([name, value], i) => ({ name, value, color: colors[i % colors.length] }));
  }, [expenses]);

  // Build KPI data
  const kpiData = useMemo(() => {
    const totalSales = invoices.filter(countsAsSale).reduce((s, i) => s + saleAmount(i, inventory), 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0) + bills.reduce((s, b) => s + b.amount, 0);
    const outstandingReceivables = invoices.filter(countsAsSale).reduce((s, invoice) => s + getInvoicePaymentSummary(invoice, receipts).remaining, 0);
    const outstandingPayables = bills.filter(b => b.status !== "paid").reduce((sum, bill) => {
      const paid = purchasePayments
        .filter(payment => normName(payment.billNumber) === normName(bill.number) && normName(payment.supplier) === normName(bill.supplier))
        .reduce((paymentSum, payment) => paymentSum + (payment.amount || 0), 0);
      return sum + Math.max(0, (bill.amount || 0) - paid);
    }, 0);

    // Bank balance from accounts + ledger
    const bankBalance = accounts.reduce((s, a) => s + a.balance, 0);

    return { totalSales, totalExpenses, netProfit: totalSales - totalExpenses, outstandingReceivables, outstandingPayables, bankBalance };
  }, [invoices, expenses, bills, accounts, inventory, receipts, purchasePayments]);

  const toggleFav = useCallback((code: string) => {
    setFavorites(prev => prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]);
  }, [setFavorites]);

  // Search across all reports
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase();
    return allReports.filter(r => r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.category.toLowerCase().includes(q));
  }, [searchQuery]);

  const generalFiltered = useMemo(() => {
    if (generalTab === "Favourites") return allReports.filter(r => r.section === "general" && favorites.includes(r.code));
    return allReports.filter(r => r.section === "general" && r.category === generalTab);
  }, [generalTab, favorites]);

  const analyticalFiltered = useMemo(() => {
    if (analyticalTab === "Favourites") return allReports.filter(r => r.section === "analytical" && favorites.includes(r.code));
    return allReports.filter(r => r.section === "analytical" && r.category === analyticalTab);
  }, [analyticalTab, favorites]);

  if (activeReport) {
    if (activeReport.code === "062") return <BankReconciliationReport accounts={accounts} ledger={ledger} onBack={() => setActiveReport(null)} />;
    return <ReportDetail report={activeReport} onBack={() => setActiveReport(null)} monthlySales={monthlySales} kpiData={kpiData} expenseBreakdown={expenseBreakdown} inventory={inventory} assets={assets} invoices={invoices} expenses={expenses} bills={bills} customers={customers} receipts={receipts} salesOrders={salesOrders} purchaseOrders={purchaseOrders} purchasePayments={purchasePayments} stockAdjustments={stockAdjustments} accounts={accounts} ledger={ledger} updateInvoice={updateInvoice} />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Reports</h1>
        <p className="text-muted-foreground text-sm">Financial reports and analytics</p>
      </div>

      {/* Search */}
      <div className="relative">
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search reports by name, code, or category..."
          className="w-full md:max-w-md h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>

      {/* Search Results */}
      {searchResults !== null && (
        <div className="bg-card border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b bg-muted/50">
            <h2 className="font-semibold text-sm">Search Results ({searchResults.length})</h2>
          </div>
          <div className="p-4">
            <ReportList reports={searchResults} onSelect={setActiveReport} favorites={favorites} onToggleFav={toggleFav} />
          </div>
        </div>
      )}

      {/* General Reports */}
      {!searchResults && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-primary">General Reports</h2>
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="border-b px-1 pt-1">
              <div className="flex flex-wrap gap-0">
                {generalCategories.map((cat) => (
                  <button key={cat} onClick={() => setGeneralTab(cat)}
                    className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 ${generalTab === cat ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"}`}>
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-4">
              <ReportList reports={generalFiltered} onSelect={setActiveReport} favorites={favorites} onToggleFav={toggleFav} />
            </div>
          </div>
        </div>
      )}

      {/* Analytical Reports */}
      {!searchResults && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-primary">Analytical Reports</h2>
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="border-b px-1 pt-1">
              <div className="flex flex-wrap gap-0">
                {analyticalCategories.map((cat) => (
                  <button key={cat} onClick={() => setAnalyticalTab(cat)}
                    className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 ${analyticalTab === cat ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"}`}>
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-4">
              <ReportList reports={analyticalFiltered} onSelect={setActiveReport} favorites={favorites} onToggleFav={toggleFav} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

