export const kpiData = {
  totalSales: 0,
  totalExpenses: 0,
  netProfit: 0,
  outstandingReceivables: 0,
  outstandingPayables: 0,
  bankBalance: 0,
};

export const monthlySales: { month: string; sales: number; expenses: number }[] = [];

export type InvoiceItem = {
  description: string;
  qty: number;
  rate: number;
  amount: number;
  inventoryItemId?: string;
  /** PO-only persisted stock contribution; absent on legacy orders saved with immediate stock addition. */
  purchaseStockQty?: number;
  discount?: number;
  bundleItemPrices?: { itemId: string; price: number; qty?: number }[];
  /** Title of an ad-hoc (on-the-spot) bundle line, shown in the Product column */
  bundleTitle?: string;
  /** Free-text notes typed by the user when building an ad-hoc bundle (kept for re-editing) */
  bundleDescription?: string;
  /** Components picked for an ad-hoc bundle (kept so the bundle can be re-opened and edited) */
  adhocLines?: { itemId: string; qty: number; rate: number }[];
};


/** Manually entered site / installation details used by the Project P&L voucher */
export type ProjectMeta = {
  pinned?: boolean;
  siteRefId?: string;
  completionDate?: string;
  leadTechnician?: string;
  labourPersons?: string;
  projectTiming?: string;
  categorySite?: string;
  projectLocation?: string;
  installationFee?: number;
  civilWork?: number;
  transportation?: number;
  fuel?: number;
  labourPayroll?: number;
  foodOther?: number;
};

export type Invoice = {
  id: string;
  number: string;
  documentNumber?: string;
  projectName?: string;
  systemCapacityKw?: number;
  salesExecutivePhone?: string;
  customer: string;
  date: string;
  dueDate: string;
  amount: number;
  status: "paid" | "pending" | "overdue" | "approved" | "returned";
  returnedFrom?: string;
  isReturn?: boolean;
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
  discount?: number;
  operatingExpense?: number;
  projectMeta?: ProjectMeta;

  payments?: { date: string; amount: number; method: string; reference?: string }[];
};

export type SalesOrder = {
  id: string;
  number: string;
  projectName?: string;
  customer: string;
  date: string;
  deliveryDate: string;
  amount: number;
  status: "confirmed" | "pending" | "shipped" | "cancelled" | "approved";
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
  advancePayment?: number;
  advancePaymentMethod?: string;
  advancePaymentRef?: string;
  location?: "main" | "store" | "completed";
};

export type Quotation = {
  id: string;
  number: string;
  documentNumber?: string;
  projectName?: string;
  systemCapacityKw?: number;
  salesExecutivePhone?: string;
  customer: string;
  date: string;
  dueDate: string;
  amount: number;
  status: "draft" | "sent" | "accepted" | "rejected";
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
  discount?: number;
};

export type Receipt = {
  id: string;
  number: string;
  customer: string;
  date: string;
  invoiceNumber: string;
  amount: number;
  paymentMethod: string;
  reference?: string;
  notes?: string;
};

export type Customer = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  address: string;
  totalBilled: number;
  outstanding: number;
};

export type Supplier = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  address: string;
  totalPaid: number;
  outstanding: number;
};

export type PurchaseOrder = {
  id: string;
  number: string;
  supplier: string;
  date: string;
  deliveryDate: string;
  amount: number;
  status: "confirmed" | "pending" | "received" | "cancelled";
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
};

export type Bill = {
  id: string;
  number: string;
  supplier: string;
  date: string;
  dueDate: string;
  amount: number;
  status: "paid" | "pending" | "overdue";
  items: InvoiceItem[];
  notes?: string;
  tax?: number;
};

export type PurchasePayment = {
  id: string;
  number: string;
  supplier: string;
  date: string;
  billNumber: string;
  amount: number;
  paymentMethod: string;
  reference?: string;
  notes?: string;
};

export type Expense = {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  paymentMethod: string;
  nominalAccount?: string;
  cashGivenTo?: string;
  projectName?: string;
};

export type InventoryItem = {
  id: string;
  name: string;
  sku: string;
  model?: string;
  uniqueCode?: string;
  qty: number;
  reorderLevel: number;
  price: number;
  category: string;
  date: string;
  costPrice: number;
  salePrice: number;
  unit: string;
  weight: number;
  stockAssetAccount: string;
  saleDiscount: number;
  purchaseDiscount: number;
  productType?: "stock" | "non-stock" | "bundle" | "old-balance";
  bundleItems?: { itemId: string; qty: number; price?: number }[];
  location?: "main" | "store";
};

export type StockAdjustment = {
  id: string;
  itemId: string;
  itemName: string;
  type: "increase" | "decrease";
  qty: number;
  reason: string;
  date: string;
  note?: string;
};

// All initial data returns empty arrays - fresh start
export function getInitialInvoices(): Invoice[] { return []; }
export function getInitialCustomers(): Customer[] { return []; }
export function getInitialSuppliers(): Supplier[] { return []; }
export function getInitialExpenses(): Expense[] { return []; }
export function getInitialInventory(): InventoryItem[] { return []; }
export function getInitialSalesOrders(): SalesOrder[] { return []; }
export function getInitialReceipts(): Receipt[] { return []; }
export function getInitialPurchaseOrders(): PurchaseOrder[] { return []; }
export function getInitialBills(): Bill[] { return []; }
export function getInitialPurchasePayments(): PurchasePayment[] { return []; }

// Keep backward compat exports
export const invoices: Invoice[] = [];
export const customers: Customer[] = [];
export const suppliers: Supplier[] = [];
export const expenses: Expense[] = [];

export const recentTransactions: { id: string; date: string; description: string; amount: number; type: "credit" | "debit" }[] = [];
