import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useCallback } from "react";
import { quotationCapacity, type QuotationSample } from "@/lib/quotationTools";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type {
  Customer, Supplier, InventoryItem, Invoice, SalesOrder, Quotation,
  Receipt, Expense, PurchaseOrder, Bill, PurchasePayment, StockAdjustment
} from "@/data/mockData";

// =================== MAPPERS ===================

// Customer
export const customerFromDb = (r: Record<string, unknown>): Customer => ({
  id: r.id as string,
  name: r.name as string,
  email: (r.email as string) || "",
  phone: (r.phone as string) || "",
  company: (r.company as string) || "",
  address: (r.address as string) || "",
  totalBilled: Number(r.total_billed) || 0,
  outstanding: Number(r.outstanding) || 0,
});
const customerToDb = (c: Customer, userId: string) => ({
  id: c.id, user_id: userId, name: c.name, email: c.email, phone: c.phone,
  company: c.company, address: c.address, total_billed: c.totalBilled, outstanding: c.outstanding,
});

// Supplier
export const supplierFromDb = (r: Record<string, unknown>): Supplier => ({
  id: r.id as string, name: r.name as string, email: (r.email as string) || "",
  phone: (r.phone as string) || "", company: (r.company as string) || "",
  address: (r.address as string) || "", totalPaid: Number(r.total_paid) || 0,
  outstanding: Number(r.outstanding) || 0,
});
const supplierToDb = (s: Supplier, userId: string) => ({
  id: s.id, user_id: userId, name: s.name, email: s.email, phone: s.phone,
  company: s.company, address: s.address, total_paid: s.totalPaid, outstanding: s.outstanding,
});

// Inventory
export const inventoryFromDb = (r: Record<string, unknown>): InventoryItem => ({
  id: r.id as string, name: r.name as string, sku: (r.sku as string) || "",
  model: (r.model as string) || "", uniqueCode: (r.unique_code as string) || "",
  qty: Number(r.qty) || 0, reorderLevel: Number(r.reorder_level) || 5,
  price: Number(r.price) || 0, category: (r.category as string) || "",
  date: (r.date as string) || "", costPrice: Number(r.cost_price) || 0,
  salePrice: Number(r.sale_price) || 0, unit: (r.unit as string) || "pcs",
  weight: Number(r.weight) || 0, stockAssetAccount: (r.stock_asset_account as string) || "Inventory Asset",
  saleDiscount: Number(r.sale_discount) || 0, purchaseDiscount: Number(r.purchase_discount) || 0,
  productType: (r.product_type as InventoryItem["productType"]) || "stock",
  bundleItems: (r.bundle_items as InventoryItem["bundleItems"]) || [],
  location: ((r.location as InventoryItem["location"]) || "main"),
});
const inventoryToDb = (i: InventoryItem, userId: string) => ({
  id: i.id, user_id: userId, name: i.name, sku: i.sku, model: i.model || "", unique_code: i.uniqueCode || "",
  qty: i.qty, reorder_level: i.reorderLevel,
  price: i.price, category: i.category, date: i.date, cost_price: i.costPrice,
  sale_price: i.salePrice, unit: i.unit, weight: i.weight, stock_asset_account: i.stockAssetAccount,
  sale_discount: i.saleDiscount, purchase_discount: i.purchaseDiscount,
  product_type: i.productType || "stock", bundle_items: i.bundleItems || [],
  location: i.location || "main",
});

// Invoice
export const invoiceFromDb = (r: Record<string, unknown>): Invoice => ({
  id: r.id as string, number: (r.number as string) || "",
  documentNumber: (r.document_number as string) || undefined,
  projectName: (r.project_name as string) || undefined,
  customer: (r.customer as string) || "", date: (r.date as string) || "",
  dueDate: (r.due_date as string) || "", amount: Number(r.amount) || 0,
  status: (r.status as Invoice["status"]) || "pending",
  items: (r.items as Invoice["items"]) || [],
  notes: (r.notes as string) || "", tax: Number(r.tax) || 0,
  discount: Number(r.discount) || 0,
  operatingExpense: Number(r.operating_expense) || 0,
  projectMeta: (r.project_meta as Invoice["projectMeta"]) || {},
  payments: (r.payments as Invoice["payments"]) || [],
});
const invoiceToDb = (i: Invoice, userId: string) => ({
  id: i.id, user_id: userId, number: i.number, document_number: i.documentNumber || "",
  project_name: i.projectName || "", customer: i.customer, date: i.date, due_date: i.dueDate,
  amount: i.amount, status: i.status, items: i.items || [], notes: i.notes || "",
  tax: i.tax || 0, discount: i.discount || 0, operating_expense: i.operatingExpense || 0,
  project_meta: i.projectMeta || {}, payments: i.payments || [],
});

// SalesOrder
const salesOrderFromDb = (r: Record<string, unknown>): SalesOrder => ({
  id: r.id as string, number: (r.number as string) || "",
  projectName: (r.project_name as string) || undefined,
  customer: (r.customer as string) || "", date: (r.date as string) || "",
  deliveryDate: (r.delivery_date as string) || "", amount: Number(r.amount) || 0,
  status: (r.status as SalesOrder["status"]) || "pending",
  items: (r.items as SalesOrder["items"]) || [],
  notes: (r.notes as string) || "", tax: Number(r.tax) || 0,
  advancePayment: Number(r.advance_payment) || 0,
  advancePaymentMethod: (r.advance_payment_method as string) || undefined,
  advancePaymentRef: (r.advance_payment_ref as string) || undefined,
  location: ((r.location as SalesOrder["location"]) || "main"),
});
const salesOrderToDb = (s: SalesOrder, userId: string) => ({
  id: s.id, user_id: userId, number: s.number, project_name: s.projectName || "",
  customer: s.customer, date: s.date, delivery_date: s.deliveryDate,
  amount: s.amount, status: s.status, items: s.items || [], notes: s.notes || "",
  tax: s.tax || 0, advance_payment: s.advancePayment || 0,
  advance_payment_method: s.advancePaymentMethod || "",
  advance_payment_ref: s.advancePaymentRef || "",
  location: s.location || "main",
});

// Quotation
export const quotationFromDb = (r: Record<string, unknown>): Quotation => ({
  id: r.id as string, number: (r.number as string) || "",
  documentNumber: (r.document_number as string) || undefined,
  projectName: (r.project_name as string) || undefined,
  systemCapacityKw: quotationCapacity(r.system_capacity_kw),
  salesExecutivePhone: (r.sales_executive_phone as string) || "",
  customer: (r.customer as string) || "", date: (r.date as string) || "",
  dueDate: (r.due_date as string) || "", amount: Number(r.amount) || 0,
  status: (r.status as Quotation["status"]) || "draft",
  items: (r.items as Quotation["items"]) || [],
  notes: (r.notes as string) || "", tax: Number(r.tax) || 0, discount: Number(r.discount) || 0,
});
export const quotationToDb = (q: Quotation, userId: string) => ({
  id: q.id, user_id: userId, number: q.number, document_number: q.documentNumber || "",
  project_name: q.projectName || "", customer: q.customer, date: q.date, due_date: q.dueDate,
  system_capacity_kw: quotationCapacity(q.systemCapacityKw) ?? null, sales_executive_phone: q.salesExecutivePhone || "",
  amount: q.amount, status: q.status, items: q.items || [], notes: q.notes || "",
  tax: q.tax || 0, discount: q.discount || 0,
});

// Receipt
const receiptFromDb = (r: Record<string, unknown>): Receipt => ({
  id: r.id as string, number: (r.number as string) || "", customer: (r.customer as string) || "",
  date: (r.date as string) || "", invoiceNumber: (r.invoice_number as string) || "",
  amount: Number(r.amount) || 0, paymentMethod: (r.payment_method as string) || "cash",
  reference: (r.reference as string) || "", notes: (r.notes as string) || "",
});
const receiptToDb = (r: Receipt, userId: string) => ({
  id: r.id, user_id: userId, number: r.number, customer: r.customer, date: r.date,
  invoice_number: r.invoiceNumber, amount: r.amount, payment_method: r.paymentMethod,
  reference: r.reference || "", notes: r.notes || "",
});

// Expense
export const expenseFromDb = (r: Record<string, unknown>): Expense => ({
  id: r.id as string, date: (r.date as string) || "", category: (r.category as string) || "",
  description: (r.description as string) || "", amount: Number(r.amount) || 0,
  paymentMethod: (r.payment_method as string) || "",
  nominalAccount: (r.nominal_account as string) || undefined,
  cashGivenTo: (r.cash_given_to as string) || undefined,
  projectName: (r.project_name as string) || undefined,
});
const expenseToDb = (e: Expense, userId: string) => ({
  id: e.id, user_id: userId, date: e.date, category: e.category,
  description: e.description, amount: e.amount, payment_method: e.paymentMethod,
  nominal_account: e.nominalAccount || null,
  cash_given_to: e.cashGivenTo || null,
  project_name: e.projectName || null,
});

// PurchaseOrder
const purchaseOrderFromDb = (r: Record<string, unknown>): PurchaseOrder => ({
  id: r.id as string, number: (r.number as string) || "", supplier: (r.supplier as string) || "",
  date: (r.date as string) || "", deliveryDate: (r.delivery_date as string) || "",
  amount: Number(r.amount) || 0, status: (r.status as PurchaseOrder["status"]) || "pending",
  items: (r.items as PurchaseOrder["items"]) || [], notes: (r.notes as string) || "",
  tax: Number(r.tax) || 0,
});
const purchaseOrderToDb = (p: PurchaseOrder, userId: string) => ({
  id: p.id, user_id: userId, number: p.number, supplier: p.supplier, date: p.date,
  delivery_date: p.deliveryDate, amount: p.amount, status: p.status,
  items: p.items || [], notes: p.notes || "", tax: p.tax || 0,
});

// Bill
const billFromDb = (r: Record<string, unknown>): Bill => ({
  id: r.id as string, number: (r.number as string) || "", supplier: (r.supplier as string) || "",
  date: (r.date as string) || "", dueDate: (r.due_date as string) || "",
  amount: Number(r.amount) || 0, status: (r.status as Bill["status"]) || "pending",
  items: (r.items as Bill["items"]) || [], notes: (r.notes as string) || "",
  tax: Number(r.tax) || 0,
});
const billToDb = (b: Bill, userId: string) => ({
  id: b.id, user_id: userId, number: b.number, supplier: b.supplier, date: b.date,
  due_date: b.dueDate, amount: b.amount, status: b.status,
  items: b.items || [], notes: b.notes || "", tax: b.tax || 0,
});

// PurchasePayment
const purchasePaymentFromDb = (r: Record<string, unknown>): PurchasePayment => ({
  id: r.id as string, number: (r.number as string) || "", supplier: (r.supplier as string) || "",
  date: (r.date as string) || "", billNumber: (r.bill_number as string) || "",
  amount: Number(r.amount) || 0, paymentMethod: (r.payment_method as string) || "cash",
  reference: (r.reference as string) || "", notes: (r.notes as string) || "",
});
const purchasePaymentToDb = (p: PurchasePayment, userId: string) => ({
  id: p.id, user_id: userId, number: p.number, supplier: p.supplier, date: p.date,
  bill_number: p.billNumber, amount: p.amount, payment_method: p.paymentMethod,
  reference: p.reference || "", notes: p.notes || "",
});

// StockAdjustment
const stockAdjFromDb = (r: Record<string, unknown>): StockAdjustment => ({
  id: r.id as string, itemId: (r.item_id as string) || "", itemName: (r.item_name as string) || "",
  type: (r.type as "increase" | "decrease") || "increase", qty: Number(r.qty) || 0,
  reason: (r.reason as string) || "", date: (r.date as string) || "",
  note: (r.note as string) || "",
});
const stockAdjToDb = (s: StockAdjustment, userId: string) => ({
  id: s.id, user_id: userId, item_id: s.itemId, item_name: s.itemName,
  type: s.type, qty: s.qty, reason: s.reason, date: s.date, note: s.note || "",
});

// =================== GENERIC HOOK ===================

function useTable<T extends { id: string }>(
  tableName: string,
  fromDb: (r: Record<string, unknown>) => T,
  toDb: (item: T, userId: string) => Record<string, unknown>,
  orderCol: string = "created_at"
) {
  const { user } = useAuth();
  const userId = user?.id;
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);

  const fetch = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    const { data: rows } = await supabase
      .from(tableName as never)
      .select("*")
      .order(orderCol, { ascending: false });
    if (rows) setData((rows as Record<string, unknown>[]).map(fromDb));
    setLoading(false);
  }, [userId, tableName, orderCol]);

  useEffect(() => { fetch(); }, [fetch]);

  // Nexia AI writes straight to the database; reload this list when it changes this table.
  useEffect(() => {
    const onChange = (e: Event) => { if ((e as CustomEvent).detail === tableName) void fetch(); };
    window.addEventListener("cb-data-changed", onChange);
    return () => window.removeEventListener("cb-data-changed", onChange);
  }, [fetch, tableName]);

  const upsert = useCallback(async (item: T) => {
    if (!userId) return;
    const row = toDb(item, userId);
    const { error } = await supabase.from(tableName as never).upsert(row as never, { onConflict: "id" });
    if (error) throw error;
    setData((prev) => {
      const exists = prev.find((d) => d.id === item.id);
      return exists ? prev.map((d) => d.id === item.id ? item : d) : [item, ...prev];
    });
  }, [userId, tableName, toDb]);

  const remove = useCallback(async (id: string) => {
    if (!userId) return;
    await supabase.from(tableName as never).delete().eq("id", id);
    setData((prev) => prev.filter((d) => d.id !== id));
  }, [userId, tableName]);

  // Replace all items (for bulk operations like inventory set)
  const replaceAll = useCallback(async (items: T[]) => {
    if (!userId) return;
    // Delete all rows visible to this user (shared data)
    const { data: existingRows } = await supabase.from(tableName as never).select("id");
    if (existingRows && existingRows.length > 0) {
      const ids = (existingRows as { id: string }[]).map(r => r.id);
      for (const id of ids) {
        await supabase.from(tableName as never).delete().eq("id", id);
      }
    }
    if (items.length > 0) {
      const rows = items.map((item) => toDb(item, userId));
      await supabase.from(tableName as never).insert(rows as never);
    }
    setData(items);
  }, [userId, tableName, toDb]);

  return { data, setData, loading, fetch, upsert, remove, replaceAll };
}

// =================== ACCOUNTS MAPPERS ===================

type CloudAccount = { id: string; name: string; accountTitle: string; code: string; reconcileDate: string; currency: string; fxBalance: number; balance: number };
const accountFromDb = (r: Record<string, unknown>): CloudAccount => ({
  id: r.id as string, name: (r.name as string) || "", accountTitle: (r.account_title as string) || "",
  code: (r.code as string) || "", reconcileDate: (r.reconcile_date as string) || "",
  currency: (r.currency as string) || "PKR", fxBalance: Number(r.fx_balance) || 0, balance: Number(r.balance) || 0,
});
const accountToDb = (a: CloudAccount, userId: string) => ({
  id: a.id, user_id: userId, name: a.name, account_title: a.accountTitle, code: a.code,
  reconcile_date: a.reconcileDate, currency: a.currency, fx_balance: a.fxBalance, balance: a.balance,
});

type LedgerEntry = { id: string; date: string; bank: string; type: "incoming" | "outgoing"; amount: number; description: string; reference: string };
const ledgerFromDb = (r: Record<string, unknown>): LedgerEntry => ({
  id: r.id as string, date: (r.date as string) || "", bank: (r.bank as string) || "",
  type: (r.type as "incoming" | "outgoing") || "incoming", amount: Number(r.amount) || 0,
  description: (r.description as string) || "", reference: (r.reference as string) || "",
});
const ledgerToDb = (e: LedgerEntry, userId: string) => ({
  id: e.id, user_id: userId, date: e.date, bank: e.bank, type: e.type,
  amount: e.amount, description: e.description, reference: e.reference,
});

type OtherPayment = { id: string; date: string; account: string; payee: string; amount: number; reference: string; description: string };
const otherPaymentFromDb = (r: Record<string, unknown>): OtherPayment => ({
  id: r.id as string, date: (r.date as string) || "", account: (r.account as string) || "",
  payee: (r.payee as string) || "", amount: Number(r.amount) || 0,
  reference: (r.reference as string) || "", description: (r.description as string) || "",
});
const otherPaymentToDb = (p: OtherPayment, userId: string) => ({
  id: p.id, user_id: userId, date: p.date, account: p.account, payee: p.payee,
  amount: p.amount, reference: p.reference, description: p.description,
});

type OtherReceipt = { id: string; date: string; account: string; receivedFrom: string; amount: number; reference: string; description: string };
const otherReceiptFromDb = (r: Record<string, unknown>): OtherReceipt => ({
  id: r.id as string, date: (r.date as string) || "", account: (r.account as string) || "",
  receivedFrom: (r.received_from as string) || "", amount: Number(r.amount) || 0,
  reference: (r.reference as string) || "", description: (r.description as string) || "",
});
const otherReceiptToDb = (r: OtherReceipt, userId: string) => ({
  id: r.id, user_id: userId, date: r.date, account: r.account, received_from: r.receivedFrom,
  amount: r.amount, reference: r.reference, description: r.description,
});

type Transfer = { id: string; date: string; fromAccount: string; toAccount: string; amount: number; reference: string };
const transferFromDb = (r: Record<string, unknown>): Transfer => ({
  id: r.id as string, date: (r.date as string) || "", fromAccount: (r.from_account as string) || "",
  toAccount: (r.to_account as string) || "", amount: Number(r.amount) || 0, reference: (r.reference as string) || "",
});
const transferToDb = (t: Transfer, userId: string) => ({
  id: t.id, user_id: userId, date: t.date, from_account: t.fromAccount, to_account: t.toAccount,
  amount: t.amount, reference: t.reference,
});

type ReconcileEntry = { id: string; date: string; account: string; statementBalance: number; bookBalance: number; difference: number; status: "reconciled" | "pending" };
const reconcileFromDb = (r: Record<string, unknown>): ReconcileEntry => ({
  id: r.id as string, date: (r.date as string) || "", account: (r.account as string) || "",
  statementBalance: Number(r.statement_balance) || 0, bookBalance: Number(r.book_balance) || 0,
  difference: Number(r.difference) || 0, status: (r.status as "reconciled" | "pending") || "pending",
});
const reconcileToDb = (e: ReconcileEntry, userId: string) => ({
  id: e.id, user_id: userId, date: e.date, account: e.account, statement_balance: e.statementBalance,
  book_balance: e.bookBalance, difference: e.difference, status: e.status,
});

// Solar Washing
export type SolarWashing = {
  id: string; date: string; customer: string; amount: number; notes: string;
  type: "washing" | "complaint"; address: string; phone: string; issue: string; panels: number;
};
const solarWashingFromDb = (r: Record<string, unknown>): SolarWashing => ({
  id: r.id as string, date: (r.date as string) || "", customer: (r.customer as string) || "",
  amount: Number(r.amount) || 0, notes: (r.notes as string) || "",
  type: ((r.type as string) === "complaint" ? "complaint" : "washing"),
  address: (r.address as string) || "", phone: (r.phone as string) || "",
  issue: (r.issue as string) || "", panels: Number(r.panels) || 0,
});
const solarWashingToDb = (w: SolarWashing, userId: string) => ({
  id: w.id, user_id: userId, date: w.date, customer: w.customer, amount: w.amount, notes: w.notes,
  type: w.type || "washing", address: w.address || null, phone: w.phone || null,
  issue: w.issue || null, panels: w.panels || 0,
});

// HR — Employees
export type Employee = {
  id: string; code: string; name: string; designation: string; department: string;
  phone: string; cnic: string; address: string; joinDate: string; salary: number;
  status: "active" | "inactive"; notes: string; biometricId: string;
};
const employeeFromDb = (r: Record<string, unknown>): Employee => ({
  id: r.id as string, code: (r.code as string) || "", name: (r.name as string) || "",
  designation: (r.designation as string) || "", department: (r.department as string) || "",
  phone: (r.phone as string) || "", cnic: (r.cnic as string) || "", address: (r.address as string) || "",
  joinDate: (r.join_date as string) || "", salary: Number(r.salary) || 0,
  status: ((r.status as Employee["status"]) || "active"), notes: (r.notes as string) || "",
  biometricId: (r.biometric_id as string) || "",
});
const employeeToDb = (e: Employee, userId: string) => ({
  id: e.id, user_id: userId, code: e.code, name: e.name, designation: e.designation,
  department: e.department, phone: e.phone, cnic: e.cnic, address: e.address,
  join_date: e.joinDate, salary: e.salary, status: e.status, notes: e.notes,
  biometric_id: e.biometricId || null,
});

// HR — Attendance
export type AttendanceRecord = {
  id: string; employeeId: string; employeeName: string; date: string;
  checkIn: string; checkOut: string; status: "present" | "absent" | "leave" | "half-day" | "holiday";
  hours: number; notes: string;
};
const attendanceFromDb = (r: Record<string, unknown>): AttendanceRecord => ({
  id: r.id as string, employeeId: (r.employee_id as string) || "",
  employeeName: (r.employee_name as string) || "", date: (r.date as string) || "",
  checkIn: (r.check_in as string) || "", checkOut: (r.check_out as string) || "",
  status: ((r.status as AttendanceRecord["status"]) || "present"),
  hours: Number(r.hours) || 0, notes: (r.notes as string) || "",
});
const attendanceToDb = (a: AttendanceRecord, userId: string) => ({
  id: a.id, user_id: userId, employee_id: a.employeeId || null, employee_name: a.employeeName,
  date: a.date, check_in: a.checkIn, check_out: a.checkOut, status: a.status,
  hours: a.hours, notes: a.notes,
});

// HR — Workplace Rules
export type WorkplaceRule = {
  id: string; title: string; category: string; description: string; effectiveDate: string; sortOrder: number;
};
const ruleFromDb = (r: Record<string, unknown>): WorkplaceRule => ({
  id: r.id as string, title: (r.title as string) || "", category: (r.category as string) || "",
  description: (r.description as string) || "", effectiveDate: (r.effective_date as string) || "",
  sortOrder: Number(r.sort_order) || 0,
});
const ruleToDb = (r: WorkplaceRule, userId: string) => ({
  id: r.id, user_id: userId, title: r.title, category: r.category,
  description: r.description, effective_date: r.effectiveDate, sort_order: r.sortOrder,
});

// HR — Payroll
export type PayrollEntry = {
  id: string; employeeId: string; employeeName: string; month: string;
  basicSalary: number; allowances: number; overtime: number; deductions: number; advance: number;
  netPay: number; status: "pending" | "paid"; paidDate: string; paymentMethod: string; notes: string;
};
const payrollFromDb = (r: Record<string, unknown>): PayrollEntry => ({
  id: r.id as string, employeeId: (r.employee_id as string) || "",
  employeeName: (r.employee_name as string) || "", month: (r.month as string) || "",
  basicSalary: Number(r.basic_salary) || 0, allowances: Number(r.allowances) || 0,
  overtime: Number(r.overtime) || 0, deductions: Number(r.deductions) || 0,
  advance: Number(r.advance) || 0, netPay: Number(r.net_pay) || 0,
  status: ((r.status as PayrollEntry["status"]) || "pending"),
  paidDate: (r.paid_date as string) || "", paymentMethod: (r.payment_method as string) || "",
  notes: (r.notes as string) || "",
});
const payrollToDb = (p: PayrollEntry, userId: string) => ({
  id: p.id, user_id: userId, employee_id: p.employeeId || null, employee_name: p.employeeName,
  month: p.month, basic_salary: p.basicSalary, allowances: p.allowances, overtime: p.overtime,
  deductions: p.deductions, advance: p.advance, net_pay: p.netPay, status: p.status,
  paid_date: p.paidDate, payment_method: p.paymentMethod, notes: p.notes,
});

// =================== EXPORTS ===================

export const useCustomersCloud = () => useTable("customers", customerFromDb, customerToDb);
export const useSuppliersCloud = () => useTable("suppliers", supplierFromDb, supplierToDb);
export const useInventoryCloud = () => useTable("inventory", inventoryFromDb, inventoryToDb);
export const useInvoicesCloud = () => useTable("invoices", invoiceFromDb, invoiceToDb);
export const useSalesOrdersCloud = () => useTable("sales_orders", salesOrderFromDb, salesOrderToDb);
export const useReceiptsCloud = () => useTable("receipts", receiptFromDb, receiptToDb);
export const useExpensesCloud = () => useTable("expenses", expenseFromDb, expenseToDb);
export const usePurchaseOrdersCloud = () => useTable("purchase_orders", purchaseOrderFromDb, purchaseOrderToDb);
export const useBillsCloud = () => useTable("bills", billFromDb, billToDb);
export const usePurchasePaymentsCloud = () => useTable("purchase_payments", purchasePaymentFromDb, purchasePaymentToDb);
export const useStockAdjustmentsCloud = () => useTable("stock_adjustments", stockAdjFromDb, stockAdjToDb, "created_at");
export const useQuotationsCloud = () => useTable("quotations", quotationFromDb, quotationToDb);

export const quotationSampleFromDb = (r: Record<string, unknown>): QuotationSample => ({
  id: r.id as string, name: (r.name as string) || "", projectName: (r.project_name as string) || "",
  systemCapacityKw: quotationCapacity(r.system_capacity_kw),
  items: (r.items as QuotationSample["items"]) || [], notes: (r.notes as string) || "",
  tax: Number(r.tax) || 0, discount: Number(r.discount) || 0,
});
export const quotationSampleToDb = (s: QuotationSample, userId: string) => ({
  id: s.id, user_id: userId, name: s.name, project_name: s.projectName, items: s.items,
  system_capacity_kw: quotationCapacity(s.systemCapacityKw) ?? null,
  notes: s.notes, tax: s.tax, discount: s.discount,
});
export function useQuotationSamplesCloud() {
  const { user, company } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["quotation-samples", company?.id, user?.id];
  const query = useQuery({
    queryKey, enabled: !!user && !!company,
    queryFn: async () => {
      const { data, error } = await supabase.from("quotation_samples" as never).select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return ((data || []) as Record<string, unknown>[]).map(quotationSampleFromDb);
    },
  });
  const reload = () => queryClient.invalidateQueries({ queryKey });
  const upsert = async (sample: QuotationSample) => {
    if (!user || !company) throw new Error("Please sign in before saving samples");
    const { error } = await supabase.from("quotation_samples" as never).upsert({ ...quotationSampleToDb(sample, user.id), company_id: company.id } as never, { onConflict: "id" });
    if (error) throw error;
    await reload();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from("quotation_samples" as never).delete().eq("id", id);
    if (error) throw error;
    await reload();
  };
  return { data: query.data || [], loading: query.isLoading, error: query.error, upsert, remove };
}
export const useAccountsCloud = () => useTable("accounts", accountFromDb, accountToDb);
export const useLedgerEntriesCloud = () => useTable("ledger_entries", ledgerFromDb, ledgerToDb);
export const useOtherPaymentsCloud = () => useTable("other_payments", otherPaymentFromDb, otherPaymentToDb);
export const useOtherReceiptsCloud = () => useTable("other_receipts", otherReceiptFromDb, otherReceiptToDb);
export const useTransfersCloud = () => useTable("transfers", transferFromDb, transferToDb);
export const useReconcileEntriesCloud = () => useTable("reconcile_entries", reconcileFromDb, reconcileToDb);
export const useSolarWashingCloud = () => useTable("solar_washing" as any, solarWashingFromDb, solarWashingToDb);
export const useEmployeesCloud = () => useTable("employees" as any, employeeFromDb, employeeToDb);
export const useAttendanceCloud = () => useTable("attendance" as any, attendanceFromDb, attendanceToDb);
export const useWorkplaceRulesCloud = () => useTable("workplace_rules" as any, ruleFromDb, ruleToDb);
export const usePayrollCloud = () => useTable("payroll" as any, payrollFromDb, payrollToDb);

// User Settings
export function useUserSettingsCloud() {
  const { user } = useAuth();
  const [customUnits, setCustomUnitsState] = useState<string[]>([]);
  const [customAccounts, setCustomAccountsState] = useState<string[]>([]);
  const [customCategories, setCustomCategoriesState] = useState<string[]>([]);

  const fetch = useCallback(async () => {
    if (!user) return;
    // Custom units/accounts/categories are shared across the whole team:
    // merge every user's saved lists, but keep writes scoped to the current user's row.
    const { data, error } = await supabase
      .from("user_settings")
      .select("user_id, custom_units, custom_accounts, custom_categories");
    if (error || !data) return;

    const mergeAll = (key: "custom_units" | "custom_accounts" | "custom_categories") => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const row of data) {
        const list = (row[key] as string[] | null) || [];
        if (!Array.isArray(list)) continue;
        for (const v of list) {
          const val = typeof v === "string" ? v.trim() : "";
          if (!val) continue;
          const k = val.toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          out.push(val);
        }
      }
      return out;
    };

    setCustomUnitsState(mergeAll("custom_units"));
    setCustomAccountsState(mergeAll("custom_accounts"));
    setCustomCategoriesState(mergeAll("custom_categories"));
  }, [user]);

  useEffect(() => { fetch(); }, [fetch]);


  const save = useCallback(async (units: string[], accounts: string[], categories: string[]) => {
    if (!user) return;
    await supabase.from("user_settings").upsert({
      user_id: user.id,
      custom_units: units,
      custom_accounts: accounts,
      custom_categories: categories,
    }, { onConflict: "user_id" });
  }, [user]);

  const setCustomUnits = useCallback(async (fn: string[] | ((prev: string[]) => string[])) => {
    setCustomUnitsState((prev) => {
      const next = typeof fn === "function" ? fn(prev) : fn;
      save(next, customAccounts, customCategories);
      return next;
    });
  }, [customAccounts, customCategories, save]);

  const setCustomAccounts = useCallback(async (fn: string[] | ((prev: string[]) => string[])) => {
    setCustomAccountsState((prev) => {
      const next = typeof fn === "function" ? fn(prev) : fn;
      save(customUnits, next, customCategories);
      return next;
    });
  }, [customUnits, customCategories, save]);

  const setCustomCategories = useCallback(async (fn: string[] | ((prev: string[]) => string[])) => {
    setCustomCategoriesState((prev) => {
      const next = typeof fn === "function" ? fn(prev) : fn;
      save(customUnits, customAccounts, next);
      return next;
    });
  }, [customUnits, customAccounts, save]);

  return { customUnits, customAccounts, customCategories, setCustomUnits, setCustomAccounts, setCustomCategories };
}
