import React, { useState, useRef, useEffect, useMemo } from "react";
import { usePagination } from "@/hooks/usePagination";
import { TablePagination } from "@/components/TablePagination";
import { getInitialInvoices, getInitialCustomers, getInitialSalesOrders, getInitialReceipts, getInitialInventory, type Invoice, type SalesOrder, type Receipt, type Customer, type InventoryItem, type Quotation } from "@/data/mockData";
import { useInvoicesCloud, useSalesOrdersCloud, useReceiptsCloud, useCustomersCloud, useInventoryCloud, useQuotationsCloud, useQuotationSamplesCloud, useLedgerEntriesCloud, useAccountsCloud } from "@/hooks/useAppData";
import { downloadQuotationExcel, quotationTotals, sampleFromQuotation, sampleSeed, shareQuotationOnWhatsApp, type QuotationSample } from "@/lib/quotationTools";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Plus, Eye, Trash2, Edit, Download, ShoppingCart, FileText, Receipt as ReceiptIcon, List, Upload, Maximize2, X, FileDown, CheckCircle, CreditCard, ChevronDown, ChevronUp, Printer, ClipboardList, ArrowRight, RotateCcw, ArrowLeftRight, CheckCircle2, Filter, BookOpen, MessageCircle, FileSpreadsheet, BookmarkPlus, Bookmark } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { InvoiceForm } from "@/components/InvoiceForm";
import { InvoicePreview } from "@/components/InvoicePreview";
import { SalesOrderPreview } from "@/components/SalesOrderPreview";
import { SalesOrderForm } from "@/components/SalesOrderForm";
import { ReceiptForm } from "@/components/ReceiptForm";
import CompletedSites from "@/pages/CompletedSites";
import { toast } from "sonner";
import { ReturnInvoiceForm } from "@/components/ReturnInvoiceForm";
import { useSettings } from "@/contexts/SettingsContext";
import { useActivityLog } from "@/hooks/useActivityLog";
import { useTrash } from "@/hooks/useTrash";
import { getInvoicePaymentSummary } from "@/utils/invoicePayments";
import { supabase } from "@/integrations/supabase/client";
import { useSearchParams } from "react-router-dom";
import { getDraft, type DraftKind } from "@/lib/drafts";
import { isStockTrackedItem, oldBalanceAmount } from "@/lib/oldBalance";
import { expandStockQty } from "@/lib/stockLines";
import { CustomerLedgerTab } from "@/components/CustomerLedgerTab";
import { saveWithRollback } from "@/lib/saveWithRollback";
import { createCustomerSearch, tokenize } from "@/lib/search";
import { useMutation } from "@tanstack/react-query";
import { isInvoicePinned, pinnedInvoicesFirst, saveInvoicePin } from "@/lib/invoicePins";
import { Pin, PinOff } from "lucide-react";

type LedgerEntry = { id: string; date: string; bank: string; type: "incoming" | "outgoing"; amount: number; description: string; reference: string };

const invoiceStatusStyles: Record<string, string> = {
  paid: "bg-success/10 text-success hover:bg-success/20 border-0",
  pending: "bg-warning/10 text-warning hover:bg-warning/20 border-0",
  overdue: "bg-destructive/10 text-destructive hover:bg-destructive/20 border-0",
  approved: "bg-primary/10 text-primary hover:bg-primary/20 border-0",
  returned: "bg-orange-500/10 text-orange-600 hover:bg-orange-500/20 border-0",
};

const soStatusStyles: Record<string, string> = {
  confirmed: "bg-primary/10 text-primary hover:bg-primary/20 border-0",
  pending: "bg-warning/10 text-warning hover:bg-warning/20 border-0",
  approved: "bg-success/10 text-success hover:bg-success/20 border-0",
  shipped: "bg-success/10 text-success hover:bg-success/20 border-0",
  cancelled: "bg-destructive/10 text-destructive hover:bg-destructive/20 border-0",
};

const quotationStatusStyles: Record<string, string> = {
  draft: "bg-muted text-muted-foreground hover:bg-muted/80 border-0",
  sent: "bg-primary/10 text-primary hover:bg-primary/20 border-0",
  accepted: "bg-success/10 text-success hover:bg-success/20 border-0",
  rejected: "bg-destructive/10 text-destructive hover:bg-destructive/20 border-0",
};

const INVOICE_WORKSPACE_KEY = "invoice-workspace-v1";
type InvoiceWorkspace = {
  activeTab: string;
  view: "list" | "form" | "preview" | "form-receipt-for-invoice" | "so-preview" | "quotation-form" | "return-form";
  documentId?: string;
  showPrices?: boolean;
};

function readInvoiceWorkspace(): InvoiceWorkspace | null {
  try {
    const raw = sessionStorage.getItem(INVOICE_WORKSPACE_KEY);
    return raw ? JSON.parse(raw) as InvoiceWorkspace : null;
  } catch {
    return null;
  }
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = values[i] || ""; });
    return obj;
  });
}

// Next document number from the highest existing suffix (never reuses a number,
// even after deletions — invoices.length + 1 caused duplicate numbers).
const nextDocNumber = (prefix: string, numbers: (string | undefined)[]) => {
  let max = 0;
  const re = new RegExp(`^${prefix}-?(\\d+)$`, "i");
  for (const n of numbers) {
    const m = re.exec((n || "").trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
};

export default function Invoices() {
  const { formatCurrency, formatDate, settings } = useSettings();
  const { log } = useActivityLog();
  const { moveToTrash } = useTrash();
  const { data: invoices, upsert: upsertInvoice, remove: removeInvoice, setData: setInvoices } = useInvoicesCloud();
  const { data: salesOrdersAll, upsert: upsertSalesOrder, remove: removeSalesOrder, setData: setSalesOrders } = useSalesOrdersCloud();
  // Sales Orders tab shows both main SOs and those moved to Store (read-only, status shown as "Moved to Store").
  const salesOrders = useMemo<SalesOrder[]>(() => salesOrdersAll.filter((s: SalesOrder) => {
    const loc = s.location || "main";
    return loc === "main" || loc === "store";
  }), [salesOrdersAll]);
  const { data: receipts, upsert: upsertReceipt, remove: removeReceipt, setData: setReceipts } = useReceiptsCloud();
  const { data: customers, upsert: upsertCustomer, setData: setCustomers } = useCustomersCloud();
  const { data: inventory, upsert: upsertInventory, setData: setInventory } = useInventoryCloud();
  // Sale documents (Invoice/Quotation/SalesOrder) are linked ONLY to Main Inventory.
  // Store Inventory items must not appear in the product picker.
  // Also dedupe by SKU/uniqueCode/name so legacy duplicate records don't leak into the picker.
  const mainInventory = useMemo(() => {
    const mainOnly = inventory.filter((i: any) => (i.location || "main") === "main");
    const byKey = new Map<string, typeof mainOnly[number]>();
    for (const it of mainOnly) {
      const key = ((it as any).uniqueCode || it.sku || it.name || it.id).toString().trim().toLowerCase();
      const existing = byKey.get(key);
      if (!existing) { byKey.set(key, it); continue; }
      // Prefer the record with higher qty; ties -> keep existing
      if ((it.qty ?? 0) > (existing.qty ?? 0)) byKey.set(key, it);
    }
    return Array.from(byKey.values());
  }, [inventory]);
  const { data: quotations, upsert: upsertQuotation, remove: removeQuotation, setData: setQuotations } = useQuotationsCloud();
  const { data: quotationSamples, loading: samplesLoading, error: samplesError, upsert: upsertSample, remove: removeSample } = useQuotationSamplesCloud();
  const [loadedSampleId, setLoadedSampleId] = useState<string | undefined>();
  const [sampleSeedData, setSampleSeedData] = useState<Record<string, unknown> | null>(null);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [sampleSource, setSampleSource] = useState<Quotation | null>(null);
  const [sampleNameInput, setSampleNameInput] = useState("");
  const { data: ledger, setData: setLedger, upsert: upsertLedger, remove: removeLedger } = useLedgerEntriesCloud();
  const { data: cloudAccounts } = useAccountsCloud();
  const savedWorkspaceRef = useRef<InvoiceWorkspace | null>(readInvoiceWorkspace());
  const workspaceRestoredRef = useRef(false);
  const [activeTab, setActiveTab] = useState(() => savedWorkspaceRef.current?.activeTab || "invoices");
  const [view, setView] = useState<"list" | "form" | "preview" | "form-receipt-for-invoice" | "so-preview" | "quotation-form" | "return-form">("list");
  const [editInvoice, setEditInvoice] = useState<Invoice | null>(null);
  const [editOrder, setEditOrder] = useState<SalesOrder | null>(null);
  const [resumeDraft, setResumeDraft] = useState<{ id: string; kind: DraftKind; data: Record<string, unknown> } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const onlyPinned = searchParams.get("pinned") === "true";
  const setOnlyPinned = (value: boolean) => setSearchParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set("pinned", "true"); else next.delete("pinned");
    return next;
  });
  const pinMutation = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => saveInvoicePin(id, pinned),
    onSuccess: (projectMeta, { id, pinned }) => {
      setInvoices(previous => previous.map(invoice => invoice.id === id ? { ...invoice, projectMeta } : invoice));
      window.dispatchEvent(new CustomEvent("cb-data-changed", { detail: "invoices" }));
      toast.success(pinned ? "Invoice pinned" : "Invoice unpinned");
    },
    onError: () => toast.error("Could not save invoice pin. Please try again."),
  });
  const draftParam = searchParams.get("draft");
  const draftHandledRef = useRef<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const [stickyHeaderH, setStickyHeaderH] = useState(0);

  useEffect(() => {
    // The window is the actual scroll container (main-scroll grows with content).
    // Listen to both window and #main-scroll to be resilient to layout changes.
    // Hysteresis prevents a compress/expand loop on short pages: compress at >40px,
    // only expand again below <10px.
    const el = document.getElementById("main-scroll");
    const getY = () => Math.max(window.scrollY || 0, el?.scrollTop || 0);
    const onScroll = () => {
      const y = getY();
      setIsScrolled(prev => (prev ? y > 10 : y > 40));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    el?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      el?.removeEventListener("scroll", onScroll);
    };
  }, []);


  useEffect(() => {
    const measure = () => setStickyHeaderH(stickyHeaderRef.current?.offsetHeight ?? 0);
    measure();
    const ro = new ResizeObserver(measure);
    if (stickyHeaderRef.current) ro.observe(stickyHeaderRef.current);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  });

  // The app's main content owns scrolling, so table headers only offset the
  // sticky page toolbar (not the top bar outside this scroll container).
  const theadTop = stickyHeaderH;


  const [editReceipt, setEditReceipt] = useState<Receipt | null>(null);
  const [viewReceipt, setViewReceipt] = useState<(Receipt & { _isBulk?: boolean; _allocations?: Receipt[] }) | null>(null);
  const [editQuotation, setEditQuotation] = useState<Quotation | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [previewSO, setPreviewSO] = useState<{ order: SalesOrder; showPrices: boolean } | null>(null);
  const [receivePaymentInvoice, setReceivePaymentInvoice] = useState<Invoice | null>(null);
  const [expandedInvoice, setExpandedInvoice] = useState<string | null>(null);
  const [confirmApproveSO, setConfirmApproveSO] = useState<SalesOrder | null>(null);
  // Always keep the full header: switching between tall/slim headers on scroll
  // changed page height and caused a visible jump/flicker loop.
  const isCompactHeader = false && isScrolled;

  // Recover the exact document/reporting workspace after a browser suspends
  // and reloads this tab. Editable forms use their visibility-saved draft.
  useEffect(() => {
    if (workspaceRestoredRef.current) return;
    const saved = savedWorkspaceRef.current;
    if (!saved || saved.view === "list") {
      workspaceRestoredRef.current = true;
      return;
    }
    const waitingForData =
      (saved.activeTab === "invoices" && invoices.length === 0) ||
      (saved.activeTab === "quotations" && quotations.length === 0) ||
      (saved.activeTab === "sales-orders" && salesOrders.length === 0) ||
      (saved.activeTab === "receipts" && receipts.length === 0);
    if (saved.documentId && waitingForData) return;

    const invoice = saved.documentId ? invoices.find(item => item.id === saved.documentId) : null;
    const quotation = saved.documentId ? quotations.find(item => item.id === saved.documentId) : null;
    const order = saved.documentId ? salesOrders.find(item => item.id === saved.documentId) : null;
    const receipt = saved.documentId ? receipts.find(item => item.id === saved.documentId) : null;

    if (saved.view === "preview" && (invoice || quotation)) setPreviewInvoice(invoice || quotation as unknown as Invoice);
    else if (saved.view === "so-preview" && order) setPreviewSO({ order, showPrices: saved.showPrices !== false });
    else if (saved.view === "form-receipt-for-invoice" && invoice) setReceivePaymentInvoice(invoice);
    else if (saved.view === "quotation-form") {
      setEditQuotation(quotation || null);
      const draftId = `quotation:${quotation?.id || "new"}`;
      const draft = getDraft(draftId);
      if (draft) setResumeDraft({ id: draftId, kind: "quotation", data: draft.data });
    } else if (saved.view === "form" && saved.activeTab === "sales-orders") {
      setEditOrder(order || null);
      const draftId = `sales-order:${order?.id || "new"}`;
      const draft = getDraft(draftId);
      if (draft) setResumeDraft({ id: draftId, kind: "sales-order", data: draft.data });
    } else if (saved.view === "form" && saved.activeTab === "receipts") setEditReceipt(receipt || null);
    else if (saved.view === "form") {
      setEditInvoice(invoice || null);
      const draftId = `invoice:${invoice?.id || "new"}`;
      const draft = getDraft(draftId);
      if (draft) setResumeDraft({ id: draftId, kind: "invoice", data: draft.data });
    }
    setView(saved.view);
    workspaceRestoredRef.current = true;
  }, [invoices, quotations, salesOrders, receipts]);

  useEffect(() => {
    if (!workspaceRestoredRef.current) return;
    const documentId = previewInvoice?.id || previewSO?.order.id || receivePaymentInvoice?.id || editQuotation?.id || editOrder?.id || editReceipt?.id || editInvoice?.id;
    const workspace: InvoiceWorkspace = { activeTab, view, documentId, showPrices: previewSO?.showPrices };
    try { sessionStorage.setItem(INVOICE_WORKSPACE_KEY, JSON.stringify(workspace)); } catch { /* best-effort browser-tab recovery */ }
  }, [activeTab, view, previewInvoice?.id, previewSO, receivePaymentInvoice?.id, editQuotation?.id, editOrder?.id, editReceipt?.id, editInvoice?.id]);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    const query = searchParams.get("search");
    if (query === null) return;
    setSearchQuery(query);
    const tab = searchParams.get("tab");
    if (tab && ["invoices", "sales-orders", "quotations", "receipts", "all"].includes(tab)) setActiveTab(tab);
    setView("list");
  }, [searchParams]);
  const [filterCustomer, setFilterCustomer] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [filterDateRange, setFilterDateRange] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");

  const invoiceFileRef = useRef<HTMLInputElement>(null);
  const soFileRef = useRef<HTMLInputElement>(null);
  const savedScrollRef = useRef<number>(0);

  useEffect(() => {
    const el = document.getElementById("main-scroll");
    if (!el) return;
    if (view === "list") {
      requestAnimationFrame(() => { el.scrollTop = savedScrollRef.current; });
      const onScroll = () => { savedScrollRef.current = el.scrollTop; };
      el.addEventListener("scroll", onScroll, { passive: true });
      return () => el.removeEventListener("scroll", onScroll);
    }
  }, [view]);

  const goList = () => { setView("list"); setEditInvoice(null); setEditOrder(null); setEditReceipt(null); setEditQuotation(null); setPreviewInvoice(null); setPreviewSO(null); setReceivePaymentInvoice(null); setResumeDraft(null); setSampleSeedData(null); setLoadedSampleId(undefined); };

  // --- Resume an auto-saved draft (?draft=<kind>:<docId>) ---
  useEffect(() => {
    if (!draftParam || draftHandledRef.current === draftParam) return;
    const stored = getDraft(draftParam);
    const clearParam = () => {
      const next = new URLSearchParams(searchParams);
      next.delete("draft");
      setSearchParams(next, { replace: true });
    };
    if (!stored) {
      draftHandledRef.current = draftParam;
      clearParam();
      toast.error("Draft not found — it may already have been saved or removed.");
      return;
    }
    const docId = stored.id.slice(stored.kind.length + 1);
    // AI-generated drafts ("ai-<ts>") are new documents, just like "new".
    const isNewDoc = docId === "new" || docId.startsWith("ai-");
    // For drafts of existing documents wait until that document is loaded.
    if (!isNewDoc) {
      const source =
        stored.kind === "invoice" ? invoices :
        stored.kind === "quotation" ? quotations : salesOrders;
      if (source.length === 0) return; // still loading
    }
    draftHandledRef.current = draftParam;
    setResumeDraft({ id: stored.id, kind: stored.kind, data: stored.data });
    if (stored.kind === "quotation") {
      setEditQuotation(isNewDoc ? null : quotations.find(q => q.id === docId) || null);
      setActiveTab("quotations");
      setView("quotation-form");
    } else if (stored.kind === "sales-order") {
      setEditOrder(isNewDoc ? null : salesOrders.find(s => s.id === docId) || null);
      setActiveTab("sales-orders");
      setView("form");
    } else {
      setEditInvoice(isNewDoc ? null : invoices.find(i => i.id === docId) || null);
      setActiveTab("invoices");
      setView("form");
    }
    clearParam();
  }, [draftParam, invoices, quotations, salesOrders, searchParams, setSearchParams]);

  const draftDataFor = (kind: DraftKind) =>
    resumeDraft && resumeDraft.kind === kind ? resumeDraft.data : null;

  const handleAddCustomer = (c: Customer) => { upsertCustomer(c); };

  // --- Invoice handlers ---
  // --- Invoice ↔ Ledger link helpers ---
  // A ledger entry created from an invoice is identified by its reference (invoice number)
  // plus the "Invoice <number>" description prefix.
  const invoiceLedgerDescription = (inv: Invoice) => `Invoice ${inv.number} — ${inv.customer}`;
  const findInvoiceLedgerEntry = (invoiceNumber: string) =>
    ledger.find((e) => e.reference === invoiceNumber && (e.description || "").startsWith(`Invoice ${invoiceNumber} `));

  const syncInvoiceLedger = async (invoice: Invoice, opt?: { account: string; amount: number } | null) => {
    const existing = findInvoiceLedgerEntry(invoice.number);
    if (!opt || !(opt.amount > 0)) {
      if (existing) await removeLedger(existing.id);
      return;
    }
    const entry: LedgerEntry = {
      id: existing?.id || crypto.randomUUID(),
      date: invoice.date,
      bank: opt.account || "Cash on Hand",
      type: "incoming",
      amount: opt.amount,
      description: invoiceLedgerDescription(invoice),
      reference: invoice.number,
    };
    await upsertLedger(entry);
  };

  const handleSaveInvoice = async (invoice: Invoice, advanceAmount?: number, advanceMethod?: string, advanceRef?: string, ledgerOpt?: { account: string; amount: number } | null) => {
    let invoiceSaved = false;
    try {
    const normalizeDocument = (value?: string) => (value || "").trim().toLowerCase();
    const invoiceNumber = normalizeDocument(invoice.number);
    const documentNumber = normalizeDocument(invoice.documentNumber);
    const previousInvoice = invoices.find((i) => i.id === invoice.id);
    if (previousInvoice) invoice.projectMeta = { ...previousInvoice.projectMeta, ...invoice.projectMeta };
    // Only block duplicates when the number is new or was actually changed —
    // editing an invoice whose number already exists must stay possible.
    const numberChanged = !previousInvoice || normalizeDocument(previousInvoice.number) !== invoiceNumber;

    const duplicateInvoiceNumber = numberChanged
      ? invoices.find((i) => normalizeDocument(i.number) === invoiceNumber && i.id !== invoice.id)
      : undefined;
    if (duplicateInvoiceNumber) {
      toast.error(`Invoice number "${invoice.number}" already exists. Please use a different number.`);
      return;
    }

    const docNumberChanged = !previousInvoice || normalizeDocument(previousInvoice.documentNumber) !== documentNumber;
    if (documentNumber && docNumberChanged) {
      const duplicateDocNumber = invoices.find((i) => normalizeDocument(i.documentNumber) === documentNumber && i.id !== invoice.id);
      if (duplicateDocNumber) {
        toast.error(`Document number "${invoice.documentNumber}" already exists. Invoice was not saved.`);
        return;
      }

      const { data: existingDocRows, error: duplicateCheckError } = await supabase
        .from("invoices" as never)
        .select("id, document_number")
        .ilike("document_number", invoice.documentNumber?.trim() || "")
        .neq("id", invoice.id)
        .limit(1);

      if (duplicateCheckError) {
        toast.error("Could not verify document number. Invoice was not saved.");
        return;
      }

      if (existingDocRows && existingDocRows.length > 0) {
        toast.error(`Document number "${invoice.documentNumber}" already exists. Invoice was not saved.`);
        return;
      }
    }

    // --- Stock sync on status change / item edit ---
    // Stock is considered deducted only while an invoice is "approved" or "paid".
    const previous = invoices.find((i) => i.id === invoice.id);
    const isDeductedStatus = (s?: Invoice["status"]) => s === "approved" || s === "paid";

    const qtyByItem = (inv?: Invoice) =>
      inv ? expandStockQty(inv.items, inventory) : new Map<string, number>();

    const oldQty = isDeductedStatus(previous?.status) ? qtyByItem(previous) : new Map<string, number>();
    const newQty = isDeductedStatus(invoice.status) ? qtyByItem(invoice) : new Map<string, number>();

    const affected = new Set<string>([...oldQty.keys(), ...newQty.keys()]);
    const stockChanges: { apply: () => Promise<void>; undo: () => Promise<void> }[] = [];
    for (const itemId of affected) {
      // Positive delta = give stock back, negative = take stock out
      const delta = (oldQty.get(itemId) || 0) - (newQty.get(itemId) || 0);
      if (delta === 0) continue;
      const invItem = inventory.find((i) => i.id === itemId);
      if (!invItem || !isStockTrackedItem(invItem)) continue;
      stockChanges.push({
        apply: () => upsertInventory({ ...invItem, qty: invItem.qty + delta }),
        undo: () => upsertInventory(invItem),
      });
    }

    await saveWithRollback(stockChanges, () => upsertInvoice(invoice));
    invoiceSaved = true;
    if (previous && isDeductedStatus(previous.status) && !isDeductedStatus(invoice.status)) {
      toast.info(`Stock restored for ${invoice.number}`);
    }
    // Do NOT deduct inventory on creation — stock deducts only on Approve

    if (!editInvoice) {
      // Create advance payment receipt if provided
      if (advanceAmount && advanceAmount > 0) {
        const advReceipt: Receipt = {
          id: crypto.randomUUID(),
          number: nextDocNumber("RCP", receipts.map(r => r.number)),
          customer: invoice.customer,
          date: invoice.date,
          invoiceNumber: invoice.number,
          amount: advanceAmount,
          paymentMethod: advanceMethod || "Cash on Hand",
          reference: advanceRef || "",
          notes: `Advance payment for ${invoice.number}`,
        };
        await upsertReceipt(advReceipt);
        // Auto-create ledger entry for advance payment
        createLedgerEntry(advReceipt);
      }
    }
    // Ledger option (create / update / remove link)
    await syncInvoiceLedger(invoice, ledgerOpt);
    goList();
    await log(editInvoice ? "edit" : "create", "invoice", invoice.id, invoice.number, `Customer: ${invoice.customer}, Amount: ${invoice.amount}`);
    toast.success(editInvoice ? "Invoice updated" : "Invoice created");
    } catch (error) {
      const message = error instanceof Error ? error.message : (error as { message?: string })?.message;
      toast.error(invoiceSaved
        ? `Invoice saved, but a related payment or ledger update failed: ${message || "Please check before retrying."}`
        : message || "Invoice could not be saved. Please try again.");
    }
  };
  const handleDeleteInvoice = async (id: string) => {
    const inv = invoices.find(i => i.id === id);
    if (inv) {
      await moveToTrash("invoice", id, inv);
      await log("delete", "invoice", id, inv.number, `Customer: ${inv.customer}`);
      const linked = findInvoiceLedgerEntry(inv.number);
      if (linked) await removeLedger(linked.id);
    }
    removeInvoice(id);
    toast.success("Invoice deleted");
  };

  // Approve Invoice → Deduct inventory stock
  const handleApproveInvoice = async (inv: Invoice) => {
    for (const [itemId, qty] of expandStockQty(inv.items, inventory)) {
      const invItem = inventory.find((i) => i.id === itemId);
      if (invItem) await upsertInventory({ ...invItem, qty: invItem.qty - qty });
    }
    await upsertInvoice({ ...inv, status: "approved" });
    await log("edit", "invoice", inv.id, inv.number, `Approved — inventory deducted`);
    toast.success(`${inv.number} approved — stock deducted`);
  };

  // Return Sale Invoice → Restore inventory stock + create return invoice
  const handleReturnInvoice = async (inv: Invoice) => {
    // Restore inventory stock (bundles expand into their components)
    for (const [itemId, qty] of expandStockQty(inv.items, inventory)) {
      const invItem = inventory.find((i) => i.id === itemId);
      if (invItem) await upsertInventory({ ...invItem, qty: invItem.qty + qty });
    }
    // Create return credit note
    const returnInvoice: Invoice = {
      id: crypto.randomUUID(),
      number: nextDocNumber("RET", invoices.filter(i => i.isReturn).map(i => i.number)),
      customer: inv.customer,
      date: new Date().toISOString().split("T")[0],
      dueDate: inv.dueDate,
      amount: -inv.amount,
      status: "paid",
      items: inv.items.map(item => ({ ...item, amount: -item.amount })),
      notes: `Return against ${inv.number}`,
      tax: inv.tax,
      returnedFrom: inv.number,
      isReturn: true,
      projectName: inv.projectName,
    };
    await upsertInvoice(returnInvoice);
    // Mark original as returned
    await upsertInvoice({ ...inv, status: "returned" });
    // Create outgoing ledger entry for refund
    const refundEntry: LedgerEntry = {
      id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
      date: returnInvoice.date,
      bank: "Cash on Hand",
      type: "outgoing",
      amount: inv.amount,
      description: `Return refund to ${inv.customer} against ${inv.number}`,
      reference: returnInvoice.number,
    };
    setLedger((prev: LedgerEntry[]) => [refundEntry, ...prev]);
    await log("create", "invoice", returnInvoice.id, returnInvoice.number, `Return against ${inv.number} — stock restored`);
    toast.success(`${inv.number} returned → ${returnInvoice.number} created, stock restored`);
  };

  // Handle Return/Exchange from the dedicated form
  const handleProcessReturn = async (data: {
    originalInvoice: Invoice;
    returnType: "return" | "exchange";
    returnItems: (import("@/data/mockData").InvoiceItem & { returnQty: number })[];
    exchangeItems: import("@/data/mockData").InvoiceItem[];
    refundAmount: number;
    refundMethod: string;
    notes: string;
  }) => {
    const { originalInvoice, returnType, returnItems: retItems, exchangeItems: exchItems, refundAmount, refundMethod, notes: retNotes } = data;
    const retNumber = nextDocNumber("RET", invoices.filter(i => i.isReturn).map(i => i.number));

    // 1. Restore stock for returned items (bundles expand into their components)
    for (const [itemId, qty] of expandStockQty(retItems, inventory, (l) => (l as typeof retItems[number]).returnQty)) {
      const invItem = inventory.find((i) => i.id === itemId);
      if (invItem) await upsertInventory({ ...invItem, qty: invItem.qty + qty });
    }

    // Calculate return value
    const returnValue = retItems.reduce((s, ri) => s + ri.returnQty * ri.rate, 0);

    // 2. Create return credit note
    const returnInvoice: Invoice = {
      id: crypto.randomUUID(),
      number: retNumber,
      customer: originalInvoice.customer,
      date: new Date().toISOString().split("T")[0],
      dueDate: originalInvoice.dueDate,
      amount: -returnValue,
      status: "paid",
      items: retItems.map((item) => ({
        description: item.description,
        qty: item.returnQty,
        rate: item.rate,
        amount: -(item.returnQty * item.rate),
        inventoryItemId: item.inventoryItemId,
      })),
      notes: retNotes || `${returnType === "exchange" ? "Exchange" : "Return"} against ${originalInvoice.number}`,
      tax: originalInvoice.tax,
      returnedFrom: originalInvoice.number,
      isReturn: true,
      projectName: originalInvoice.projectName,
    };
    await upsertInvoice(returnInvoice);

    // 3. Check if all items are fully returned → mark original as returned
    const allItemsReturned = originalInvoice.items.every((origItem, idx) => {
      const retItem = retItems.find((ri) => ri.description === origItem.description && ri.inventoryItemId === origItem.inventoryItemId);
      return retItem && retItem.returnQty >= origItem.qty;
    });
    if (allItemsReturned) {
      await upsertInvoice({ ...originalInvoice, status: "returned" });
    }

    // 4. If exchange: create a new invoice for exchange items + deduct stock
    if (returnType === "exchange" && exchItems.length > 0) {
      const exchTotal = exchItems.reduce((s, i) => s + i.amount, 0);
      const exchInvoice: Invoice = {
        id: crypto.randomUUID(),
        number: `INV-${String(invoices.length + 2).padStart(3, "0")}`,
        customer: originalInvoice.customer,
        date: new Date().toISOString().split("T")[0],
        dueDate: originalInvoice.dueDate,
        amount: exchTotal,
        status: "approved",
        items: exchItems,
        notes: `Exchange against ${originalInvoice.number} (${retNumber})`,
        projectName: originalInvoice.projectName,
      };
      // Deduct stock for exchange items (bundles expand into their components)
      for (const [itemId, qty] of expandStockQty(exchItems, inventory)) {
        const invItem = inventory.find((i) => i.id === itemId);
        if (invItem) await upsertInventory({ ...invItem, qty: invItem.qty - qty });
      }
      await upsertInvoice(exchInvoice);
      await log("create", "invoice", exchInvoice.id, exchInvoice.number, `Exchange invoice from ${originalInvoice.number}`);
    }

    // 5. Create refund ledger entry if there's a refund
    if (refundAmount > 0) {
      const refundEntry: LedgerEntry = {
        id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
        date: returnInvoice.date,
        bank: refundMethod,
        type: "outgoing",
        amount: refundAmount,
        description: `${returnType === "exchange" ? "Exchange" : "Return"} refund to ${originalInvoice.customer} against ${originalInvoice.number}`,
        reference: retNumber,
      };
      setLedger((prev: LedgerEntry[]) => [refundEntry, ...prev]);
    }

    goList();
    await log("create", "invoice", returnInvoice.id, retNumber, `${returnType === "exchange" ? "Exchange" : "Return"} against ${originalInvoice.number} — stock restored`);
    toast.success(
      returnType === "exchange"
        ? `Exchange processed → ${retNumber} created, new invoice issued`
        : `Return processed → ${retNumber} created, stock restored`
    );
  };

  // --- Sales Order handlers ---
  const handleSaveSO = async (order: SalesOrder) => {
    await upsertSalesOrder(order);
    goList();
    await log(editOrder ? "edit" : "create", "sales_order", order.id, order.number, `Customer: ${order.customer}, Amount: ${order.amount}`);
    toast.success(editOrder ? "Sales Order updated" : "Sales Order created");
  };
  const handleDeleteSO = async (id: string) => {
    const so = salesOrders.find(s => s.id === id);
    if (so) {
      await moveToTrash("sales_order", id, so);
      await log("delete", "sales_order", id, so.number, `Customer: ${so.customer}`);
    }
    removeSalesOrder(id);
    toast.success("Sales Order deleted");
  };

  // Approve Sales Order → Convert to Invoice + Deduct Inventory
  const handleApproveSO = async (so: SalesOrder) => {
    const newInvoice: Invoice = {
      id: crypto.randomUUID(),
      number: nextDocNumber("INV", invoices.map(i => i.number)),
      projectName: so.projectName,
      customer: so.customer,
      date: new Date().toISOString().split("T")[0],
      dueDate: so.deliveryDate,
      amount: so.amount,
      status: "pending",
      items: so.items,
      notes: so.notes ? `From ${so.number}. ${so.notes}` : `Converted from ${so.number}`,
      tax: so.tax,
    };
    await upsertInvoice(newInvoice);
    for (const item of so.items) {
      if (item.inventoryItemId) {
        const invItem = inventory.find((inv) => inv.id === item.inventoryItemId);
        if (invItem && isStockTrackedItem(invItem)) await upsertInventory({ ...invItem, qty: invItem.qty - item.qty });
      }
    }
    if (so.advancePayment && so.advancePayment > 0) {
      const newReceipt: Receipt = {
        id: crypto.randomUUID(),
        number: nextDocNumber("RCP", receipts.map(r => r.number)),
        customer: so.customer, date: so.date, invoiceNumber: newInvoice.number,
        amount: so.advancePayment, paymentMethod: so.advancePaymentMethod || "cash",
        reference: so.advancePaymentRef, notes: `Advance payment against ${so.number}`,
      };
      await upsertReceipt(newReceipt);
    }
    await upsertSalesOrder({ ...so, status: "approved" });
    await log("create", "invoice", newInvoice.id, newInvoice.number, `Converted from ${so.number}`);
    toast.success(`${so.number} approved → Invoice ${newInvoice.number} created`);
  };

  // --- Receipt handlers ---
  // Helper: create ledger entry for payment received
  const createLedgerEntry = (receipt: Receipt) => {
    const entry: LedgerEntry = {
      id: crypto.randomUUID(),
      date: receipt.date,
      bank: receipt.paymentMethod || "Cash on Hand",
      type: "incoming",
      amount: receipt.amount,
      description: `Payment from ${receipt.customer} against ${receipt.invoiceNumber}`,
      reference: receipt.reference || receipt.number,
    };
    upsertLedger(entry);
  };

  const handleSaveReceipt = async (receipt: Receipt, discountAmount?: number) => {
    await upsertReceipt(receipt);
    // Discount given while receiving payment reduces the invoice balance
    if (discountAmount && discountAmount > 0) {
      const target = invoices.find(
        (inv) =>
          inv.number.trim().toLowerCase() === (receipt.invoiceNumber || "").trim().toLowerCase() &&
          inv.customer.trim().toLowerCase() === receipt.customer.trim().toLowerCase(),
      ) || invoices.find((inv) => inv.number.trim().toLowerCase() === (receipt.invoiceNumber || "").trim().toLowerCase());
      if (target) {
        const newAmount = Math.max(0, (target.amount || 0) - discountAmount);
        const paidSoFar =
          getInvoicePaymentSummary(target, receipts.filter((r) => r.id !== receipt.id)).totalPaid + (receipt.amount || 0);
        await upsertInvoice({
          ...target,
          amount: newAmount,
          discount: (target.discount || 0) + discountAmount,
          status: paidSoFar >= newAmount - 0.01 ? "paid" : target.status,
        });
      }
    }
    // Auto-create ledger entry in accounts
    if (!editReceipt) {
      createLedgerEntry(receipt);
    }
    goList();
    await log(editReceipt ? "edit" : "create", "receipt", receipt.id, receipt.number, `Customer: ${receipt.customer}, Amount: ${receipt.amount}`);
    toast.success(editReceipt ? "Receipt updated" : "Receipt created");
  };

  const handleSaveBulkReceipts = async (newReceipts: Receipt[]) => {
    for (const r of newReceipts) {
      await upsertReceipt(r);
      await log("create", "receipt", r.id, r.number, `Customer: ${r.customer}, Amount: ${r.amount} (bulk)`);
    }
    // Single consolidated ledger entry for the whole bulk receipt
    if (newReceipts.length > 0) {
      const total = newReceipts.reduce((s, r) => s + r.amount, 0);
      const first = newReceipts[0];
      const invoiceList = newReceipts.map((r) => `${r.invoiceNumber}:${r.amount.toFixed(2)}`).join(", ");
      const entry: LedgerEntry = {
        id: crypto.randomUUID(),
        date: first.date,
        bank: first.paymentMethod || "Cash on Hand",
        type: "incoming",
        amount: total,
        description: `Bulk payment from ${first.customer} (${newReceipts.length} invoices) — ${invoiceList}`,
        reference: first.reference || first.number,
      };
      upsertLedger(entry);
    }
    goList();
    const total = newReceipts.reduce((s, r) => s + r.amount, 0);
    toast.success(`Receipt ${newReceipts[0]?.number} created • Total ${total.toLocaleString()} across ${newReceipts.length} invoice(s)`);
  };
  const handleDeleteReceipt = async (id: string) => {
    const r = receipts.find(rc => rc.id === id);
    if (r) {
      await moveToTrash("receipt", id, r);
      await log("delete", "receipt", id, r.number, `Customer: ${r.customer}`);
    }
    removeReceipt(id);
    toast.success("Receipt deleted");
  };

  // --- Quotation handlers ---
  const handleSaveQuotation = async (quotation: Quotation) => {
    await upsertQuotation(quotation);
    goList();
    await log(editQuotation ? "edit" : "create", "quotation", quotation.id, quotation.number, `Customer: ${quotation.customer}, Amount: ${quotation.amount}`);
    toast.success(editQuotation ? "Quotation updated" : "Quotation created");
  };
  const handleDeleteQuotation = async (id: string) => {
    const q = quotations.find(qt => qt.id === id);
    if (q) {
      await moveToTrash("quotation", id, q);
      await log("delete", "quotation", id, q.number, `Customer: ${q.customer}`);
    }
    removeQuotation(id);
    toast.success("Quotation deleted");
  };
  const handleSaveSample = async (sample: QuotationSample) => {
    try {
      await upsertSample(sample);
      toast.success(`Sample "${sample.name}" saved`);
      return true;
    } catch {
      toast.error("Could not save the sample. Please try again.");
      return false;
    }
  };
  const handleUseSample = (sample: QuotationSample) => {
    setEditQuotation(null); setResumeDraft(null);
    setSampleSeedData(sampleSeed(sample));
    setLoadedSampleId(sample.id);
    setSamplesOpen(false);
    setView("quotation-form");
  };
  const handleDeleteSample = async (sample: QuotationSample) => {
    await removeSample(sample.id);
    toast.success(`Sample "${sample.name}" deleted`);
  };
  const quotationPhone = (q: Quotation) => {
    const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();
    return customers.find((c) => norm(c.name) === norm(q.customer) || norm(`${c.name} [${c.company}]`) === norm(q.customer))?.phone;
  };
  const handleConvertQuotationToSO = async (q: Quotation) => {
    const newSO: SalesOrder = {
      id: crypto.randomUUID(),
      number: nextDocNumber("SO", salesOrders.map(o => o.number)),
      projectName: q.projectName,
      customer: q.customer,
      date: new Date().toISOString().split("T")[0],
      deliveryDate: q.dueDate,
      amount: q.amount,
      status: "pending",
      items: q.items,
      notes: q.notes ? `From ${q.number}. ${q.notes}` : `Converted from ${q.number}`,
      tax: q.tax,
    };
    await upsertSalesOrder(newSO);
    await upsertQuotation({ ...q, status: "accepted" });
    await log("create", "sales_order", newSO.id, newSO.number, `Converted from quotation ${q.number}`);
    toast.success(`${q.number} → Sales Order ${newSO.number} created`);
  };

  // --- Import handlers ---
  const handleImportInvoices = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const rows = parseCSV(ev.target?.result as string);
        const newInvoices: Invoice[] = rows.map((r, i) => ({
          id: `imp-inv-${Date.now()}-${i}`,
          number: r.number || `INV-IMP-${i + 1}`,
          customer: r.customer || "Unknown",
          date: r.date || new Date().toISOString().slice(0, 10),
          dueDate: r.duedate || r["due date"] || r.due_date || new Date().toISOString().slice(0, 10),
          amount: parseFloat(r.amount) || 0,
          status: (r.status as Invoice["status"]) || "pending",
          items: [{ description: r.description || "Imported item", qty: parseFloat(r.quantity) || 1, rate: parseFloat(r.price || r.amount) || 0, amount: parseFloat(r.amount) || 0 }],
          tax: parseFloat(r.tax) || 0,
          notes: r.notes || "Imported via CSV",
        }));
        newInvoices.forEach((inv) => upsertInvoice(inv));
        setInvoices((prev) => [...prev, ...newInvoices]);
        toast.success(`${newInvoices.length} invoice(s) imported`);
      } catch { toast.error("Failed to parse CSV file"); }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleImportSalesOrders = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const rows = parseCSV(ev.target?.result as string);
        const newOrders: SalesOrder[] = rows.map((r, i) => ({
          id: `imp-so-${Date.now()}-${i}`,
          number: r.number || `SO-IMP-${i + 1}`,
          customer: r.customer || "Unknown",
          date: r.date || new Date().toISOString().slice(0, 10),
          deliveryDate: r.deliverydate || r["delivery date"] || r.delivery_date || new Date().toISOString().slice(0, 10),
          amount: parseFloat(r.amount) || 0,
          status: (r.status as SalesOrder["status"]) || "pending",
          items: [{ description: r.description || "Imported item", qty: parseFloat(r.quantity) || 1, rate: parseFloat(r.price || r.amount) || 0, amount: parseFloat(r.amount) || 0 }],
          notes: r.notes || "Imported via CSV",
        }));
        newOrders.forEach((order) => upsertSalesOrder(order));
        setSalesOrders((prev) => [...prev, ...newOrders]);
        toast.success(`${newOrders.length} sales order(s) imported`);
      } catch { toast.error("Failed to parse CSV file"); }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Unique customer names for filter dropdowns
  const uniqueCustomers = Array.from(new Set([
    ...invoices.map((i) => i.customer),
    ...salesOrders.map((s) => s.customer),
    ...receipts.map((r) => r.customer),
    ...quotations.map((q) => q.customer),
  ].filter((c): c is string => !!c && c.trim() !== ""))).sort();

  // Date range filter helper
  const isInDateRange = (dateStr: string) => {
    if (filterDateRange === "all") return true;
    const d = new Date(dateStr);
    const now = new Date();
    if (filterDateRange === "today") return d.toDateString() === now.toDateString();
    if (filterDateRange === "7days") return d >= new Date(now.getTime() - 7 * 86400000);
    if (filterDateRange === "30days") return d >= new Date(now.getTime() - 30 * 86400000);
    if (filterDateRange === "90days") return d >= new Date(now.getTime() - 90 * 86400000);
    if (filterDateRange === "thisyear") return d.getFullYear() === now.getFullYear();
    if (filterDateRange === "custom") {
      if (customDateFrom && d < new Date(customDateFrom)) return false;
      if (customDateTo && d > new Date(customDateTo + "T23:59:59")) return false;
      return true;
    }
    return true;
  };
  const matchCustomer = (customer: string) => filterCustomer === "all" || customer === filterCustomer;
  const matchStatus = (status: string) => filterStatus === "all" || status === filterStatus;

  // Unique statuses
  const uniqueStatuses = Array.from(new Set([
    ...invoices.map((i) => i.status),
    ...salesOrders.map((s) => s.status),
    ...receipts.map((r) => r.paymentMethod),
  ].filter((s): s is string => !!s && s.trim() !== ""))).sort();

  // --- Search helper ---
  const customerSearch = useMemo(() => createCustomerSearch(customers), [customers]);
  const matchSearchFields = (...fields: string[]) => customerSearch(tokenize(searchQuery), ...fields);

  // --- Filtered data ---
  const filteredInvoices = pinnedInvoicesFirst(invoices.filter((i) => !i.isReturn && matchCustomer(i.customer) && isInDateRange(i.date) && matchStatus(i.status) && matchSearchFields(i.number, i.customer, i.notes || "", i.projectName || "", i.documentNumber || "")), onlyPinned);
  const filteredSO = salesOrders.filter((s) => matchCustomer(s.customer) && isInDateRange(s.date) && matchStatus(s.status) && matchSearchFields(s.number, s.customer, s.notes || "", s.projectName || ""));
  const filteredReceiptsRaw = receipts.filter((r) => matchCustomer(r.customer) && isInDateRange(r.date) && matchStatus(r.paymentMethod) && matchSearchFields(r.number, r.customer, r.invoiceNumber, r.reference || ""));
  // Group rows that share the same receipt number (bulk allocations) into one display row
  const filteredReceipts = React.useMemo(() => {
    const groups = new Map<string, { rows: Receipt[]; total: number }>();
    for (const r of filteredReceiptsRaw) {
      const key = `${r.number}||${r.customer}||${formatDate(r.date)}`;
      const g = groups.get(key) || { rows: [], total: 0 };
      g.rows.push(r);
      g.total += Number(r.amount) || 0;
      groups.set(key, g);
    }
    return Array.from(groups.values()).map(({ rows, total }) => {
      const first = rows[0];
      const isBulk = rows.length > 1;
      return {
        ...first,
        amount: total,
        invoiceNumber: isBulk
          ? rows.map(x => `${x.invoiceNumber}: ${formatCurrency(Number(x.amount) || 0)}`).join(" • ")
          : first.invoiceNumber,
        _isBulk: isBulk,
        _allocations: rows,
      } as Receipt & { _isBulk: boolean; _allocations: Receipt[] };
    });
  }, [filteredReceiptsRaw, formatCurrency]);

  const filteredQuotations = quotations.filter((q) => matchCustomer(q.customer) && isInDateRange(q.date) && matchStatus(q.status) && matchSearchFields(q.number, q.customer, q.notes || "", q.projectName || ""));

  // --- All Sales data combined ---
  const allSalesDataRaw = [
    ...invoices.map((inv) => ({ ...inv, type: "Invoice" as const, statusStyle: invoiceStatusStyles[inv.status] })),
    ...salesOrders.map((so) => ({ id: so.id, number: so.number, customer: so.customer, date: so.date, dueDate: so.deliveryDate, amount: so.amount, status: so.status, type: "Sales Order" as const, statusStyle: soStatusStyles[so.status] })),
    ...receipts.map((r) => ({ id: r.id, number: r.number, customer: r.customer, date: r.date, dueDate: r.invoiceNumber, amount: r.amount, status: r.paymentMethod, type: "Receipt" as const, statusStyle: "bg-primary/10 text-primary hover:bg-primary/20 border-0" })),
    ...quotations.map((q) => ({ id: q.id, number: q.number, customer: q.customer, date: q.date, dueDate: q.dueDate, amount: q.amount, status: q.status, type: "Quotation" as const, statusStyle: quotationStatusStyles[q.status] || "" })),
  ];
  const allSalesData = allSalesDataRaw
    .filter((item) => matchCustomer(item.customer) && isInDateRange(item.date) && matchStatus(item.status) && matchSearchFields(item.number, item.customer))
    .filter((item) => filterType === "all" || item.type === filterType)
    .sort((a, b) => b.date.localeCompare(a.date));

  // Pagination hooks - MUST be before any early returns
  const pgInvoices = usePagination(filteredInvoices);
  const pgSO = usePagination(filteredSO);
  const pgReceipts = usePagination(filteredReceipts);
  const pgQuotations = usePagination(filteredQuotations);
  const pgAll = usePagination(allSalesData);

  // Reset pages when tab or filters change
  useEffect(() => { pgInvoices.resetPage(); pgSO.resetPage(); pgReceipts.resetPage(); pgQuotations.resetPage(); pgAll.resetPage(); }, [searchQuery, filterCustomer, filterType, filterDateRange, filterStatus, activeTab, onlyPinned]);

  const clearFilters = () => { setSearchQuery(""); setFilterCustomer("all"); setFilterType("all"); setFilterDateRange("all"); setFilterStatus("all"); setCustomDateFrom(""); setCustomDateTo(""); setOnlyPinned(false); };
  const hasActiveFilters = searchQuery.trim() !== "" || filterCustomer !== "all" || filterType !== "all" || filterDateRange !== "all" || filterStatus !== "all" || (activeTab === "invoices" && onlyPinned);

  // ========== EARLY RETURNS FOR FORM / PREVIEW VIEWS ==========
  const findCustomerByLabel = (label?: string) => {
    if (!label) return undefined;
    const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();
    return customers.find((c) => norm(c.name) === norm(label) || norm(`${c.name} [${c.company}]`) === norm(label));
  };
  if (view === "preview" && previewInvoice) {
    const isQ = (previewInvoice.number || "").startsWith("QTN");
    const cust = findCustomerByLabel(previewInvoice.customer);
    const normName = (v?: string | null) => (v ?? "").trim().toLowerCase();
    const customerOutstanding = isQ
      ? 0
      : invoices
          .filter((inv) => normName(inv.customer) === normName(previewInvoice.customer))
          .reduce((sum, inv) => sum + getInvoicePaymentSummary(inv, receipts).remaining, 0);
    return <InvoicePreview invoice={previewInvoice} onClose={goList} receipts={receipts} customerOutstanding={customerOutstanding} docType={isQ ? "quotation" : "invoice"} customerPhone={cust?.phone} customerAddress={cust?.address} />;
  }
  if (view === "so-preview" && previewSO) {
    return <SalesOrderPreview order={previewSO.order} onClose={goList} showPrices={previewSO.showPrices} customers={customers} inventory={inventory} />;
  }
  if (view === "return-form") {
    return <ReturnInvoiceForm invoices={invoices.filter(i => !i.isReturn)} inventory={inventory} onSaveReturn={handleProcessReturn} onCancel={goList} nextReturnNumber={nextDocNumber("RET", invoices.filter(i => i.isReturn).map(i => i.number))} accounts={cloudAccounts as any} />;
  }
  if (view === "form-receipt-for-invoice" && receivePaymentInvoice) {
    return <ReceiptForm onSave={handleSaveReceipt} onSaveBulk={handleSaveBulkReceipts} onCancel={goList} customers={customers} invoices={invoices} receipts={receipts} editReceipt={null} nextNumber={nextDocNumber("RCP", receipts.map(r => r.number))} accounts={cloudAccounts as any} prefillInvoice={receivePaymentInvoice} />;
  }
  if (view === "quotation-form") {
    return <InvoiceForm onSave={(inv) => handleSaveQuotation(inv as unknown as Quotation)} onCancel={goList} customers={customers} inventory={mainInventory} editInvoice={editQuotation as unknown as Invoice | null} onAddCustomer={handleAddCustomer} nextNumber={editQuotation ? editQuotation.number : nextDocNumber("QTN", quotations.map(q => q.number))} accounts={cloudAccounts as any} draftKind="quotation" initialDraft={sampleSeedData ?? draftDataFor("quotation")} samples={quotationSamples} initialSampleId={loadedSampleId} onSaveSample={handleSaveSample} />;
  }
  if (view === "form") {
    if (activeTab === "sales-orders" || editOrder) {
      return <SalesOrderForm onSave={handleSaveSO} onCancel={goList} customers={customers} inventory={mainInventory} editOrder={editOrder} onAddCustomer={handleAddCustomer} nextNumber={editOrder ? editOrder.number : nextDocNumber("SO", salesOrders.map(o => o.number))} initialDraft={draftDataFor("sales-order")} />;
    }
    if (activeTab === "receipts" || editReceipt) {
      return <ReceiptForm onSave={handleSaveReceipt} onSaveBulk={handleSaveBulkReceipts} onCancel={goList} customers={customers} invoices={invoices} receipts={receipts} editReceipt={editReceipt} nextNumber={editReceipt ? editReceipt.number : nextDocNumber("RCP", receipts.map(r => r.number))} accounts={cloudAccounts as any} />;
    }
    return <InvoiceForm onSave={handleSaveInvoice} onCancel={goList} customers={customers} inventory={mainInventory} editInvoice={editInvoice} onAddCustomer={handleAddCustomer} nextNumber={editInvoice ? editInvoice.number : nextDocNumber("INV", invoices.map(i => i.number))} receipts={receipts} accounts={cloudAccounts as any} initialLedger={(() => { if (!editInvoice) return null; const e = findInvoiceLedgerEntry(editInvoice.number); return e ? { account: e.bank, amount: e.amount } : null; })()} draftKind="invoice" initialDraft={draftDataFor("invoice")} />;
  }

  // --- Export CSV ---
  const exportCSV = (headers: string[], rows: string[][], filename: string) => {
    const csv = [headers.join(","), ...rows.map((r) => r.map((c) => `"${c}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} row(s)`);
  };

  const handleExport = () => {
    if (activeTab === "invoices") {
      exportCSV(["Number", "Customer", "Date", "Due Date", "Amount", "Status"],
        filteredInvoices.map((i) => [i.number, i.customer, i.date, i.dueDate, String(i.amount), i.status]), "invoices.csv");
    } else if (activeTab === "sales-orders") {
      exportCSV(["Number", "Customer", "Date", "Delivery Date", "Amount", "Status"],
        filteredSO.map((s) => [s.number, s.customer, s.date, s.deliveryDate, String(s.amount), s.status]), "sales-orders.csv");
    } else if (activeTab === "receipts") {
      exportCSV(["Number", "Customer", "Date", "Invoice", "Amount", "Payment Method"],
        filteredReceipts.map((r) => [r.number, r.customer, r.date, r.invoiceNumber, String(r.amount), r.paymentMethod]), "receipts.csv");
    } else {
      exportCSV(["Type", "Number", "Customer", "Date", "Amount", "Status"],
        allSalesData.map((i) => [i.type, i.number, i.customer, i.date, String(i.amount), i.status]), "sales-all.csv");
    }
  };

  const newButtonLabel = activeTab === "sales-orders" ? "New Sales Order" : activeTab === "receipts" ? "New Receipt" : activeTab === "quotations" ? "New Quotation" : activeTab === "returns" ? "New Return" : "New Invoice";
  const handleNewClick = () => {
    setEditInvoice(null); setEditOrder(null); setEditReceipt(null); setEditQuotation(null);
    if (activeTab === "quotations") { setView("quotation-form"); }
    else if (activeTab === "returns") { setView("return-form"); }
    else { setView("form"); }
  };

  // Hidden file inputs
  const hiddenInputs = (
    <>
      <input type="file" accept=".csv" ref={invoiceFileRef} className="hidden" onChange={handleImportInvoices} />
      <input type="file" accept=".csv" ref={soFileRef} className="hidden" onChange={handleImportSalesOrders} />
    </>
  );

  // Filter bar component matching reference design
  const FilterBar = ({ showType }: { showType?: boolean }) => (
    <div className="flex flex-wrap items-end gap-3 py-3 px-4 border-b bg-muted/30">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Search</span>
        <Input placeholder="Search by number, customer..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-[200px] h-8 text-sm" />
      </div>
      {showType && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">Type</span>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="w-[120px] h-8 text-sm">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="Quotation">Quotation</SelectItem>
              <SelectItem value="Invoice">Invoice</SelectItem>
              <SelectItem value="Sales Order">Sales Order</SelectItem>
              <SelectItem value="Receipt">Receipt</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Customers</span>
        <Select value={filterCustomer} onValueChange={setFilterCustomer}>
          <SelectTrigger className="w-[160px] h-8 text-sm">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Customers</SelectItem>
            {uniqueCustomers.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Status</span>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="w-[130px] h-8 text-sm">
            <SelectValue placeholder="All" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {uniqueStatuses.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Date Range</span>
        <Select value={filterDateRange} onValueChange={setFilterDateRange}>
          <SelectTrigger className="w-[130px] h-8 text-sm">
            <SelectValue placeholder="All Dates" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Dates</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="7days">Last 7 Days</SelectItem>
            <SelectItem value="30days">Last 30 Days</SelectItem>
            <SelectItem value="90days">Last 90 Days</SelectItem>
            <SelectItem value="thisyear">This Year</SelectItem>
            <SelectItem value="custom">Custom Range</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {filterDateRange === "custom" && (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">From</span>
            <DateInput className="w-[140px] h-8 text-sm" value={customDateFrom} onChange={(v) => setCustomDateFrom(v)} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">To</span>
            <DateInput className="w-[140px] h-8 text-sm" value={customDateTo} onChange={(v) => setCustomDateTo(v)} />
          </div>
        </>
      )}
      {activeTab === "invoices" && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">Pinned</span>
          <Button variant={onlyPinned ? "default" : "outline"} size="sm" className="h-8" aria-pressed={onlyPinned} onClick={() => setOnlyPinned(!onlyPinned)}>
            <Pin className="w-3.5 h-3.5 mr-1" />Pinned Invoices ({invoices.filter(i => !i.isReturn && isInvoicePinned(i)).length})
          </Button>
        </div>
      )}
      <Button variant="outline" size="sm" className="h-8" onClick={handleExport}>
        <FileDown className="w-3.5 h-3.5 mr-1" />
        Export
      </Button>
      {hasActiveFilters && (
        <Button variant="outline" size="sm" className="h-8" onClick={clearFilters}>
          <X className="w-3 h-3 mr-1" />
          Clear
        </Button>
      )}
    </div>
  );

  return (
    <div>
      {hiddenInputs}
      <Dialog open={samplesOpen} onOpenChange={setSamplesOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Sample Quotations</DialogTitle><DialogDescription>Saved items and prices for your next quotation.</DialogDescription></DialogHeader>
          <div className="space-y-2">
            {samplesLoading && <p className="py-4 text-center text-muted-foreground">Loading samples…</p>}
            {samplesError && <p className="py-4 text-center text-destructive">Could not load sample quotations. Please try again later.</p>}
            {quotationSamples.map((sample) => (
              <div key={sample.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3">
                <div className="min-w-0 flex-1"><h3 className="font-semibold break-words">{sample.name}</h3>
                  <p className="text-sm text-muted-foreground">{sample.items.length} items · {formatCurrency(quotationTotals(sample).total)}</p>
                  <p className="text-xs text-muted-foreground break-words">{sample.items.map(i => i.bundleTitle || i.description).join(", ")}</p>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="sm" onClick={() => handleUseSample(sample)}>Use sample</Button>
                  <ConfirmDeleteDialog title="Delete sample quotation?" description={`Delete ${sample.name}? Existing quotations will not change.`} onConfirm={() => handleDeleteSample(sample)} />
                </div>
              </div>
            ))}
            {!samplesLoading && !samplesError && !quotationSamples.length && <p className="py-6 text-center text-muted-foreground">No sample quotations yet.</p>}
          </div>
          <DialogFooter><Button onClick={() => { setSamplesOpen(false); setEditQuotation(null); setSampleSeedData(null); setView("quotation-form"); }}><Plus className="w-4 h-4 mr-1" /> New quotation</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!sampleSource} onOpenChange={(open) => { if (!open) setSampleSource(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Save as sample quotation</DialogTitle><DialogDescription>Keep the items and rates for future customers.</DialogDescription></DialogHeader>
          <Input aria-label="Sample name" placeholder="e.g. 5kW Hybrid System" value={sampleNameInput} onChange={e => setSampleNameInput(e.target.value)} />
          <DialogFooter><Button disabled={!sampleNameInput.trim()} onClick={async () => {
            if (!sampleSource) return;
            const saved = await handleSaveSample(sampleFromQuotation(sampleNameInput, sampleSource));
            if (saved) setSampleSource(null);
          }}>Save sample</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); goList(); }}>
        <div
          ref={stickyHeaderRef}
          className={`sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 transition-all duration-300 ease-out ${
            isCompactHeader
              ? "bg-background/75 backdrop-blur-xl py-2 border-b border-border/60 shadow-[0_4px_16px_-8px_rgba(0,0,0,0.15)]"
              : "bg-background pt-3 pb-3 space-y-4 border-b"
          }`}
        >
          {isCompactHeader ? (
            // Compact single-row toolbar: icon + title + inline tabs pill + filters + new button
            <div className="flex items-center gap-2 flex-nowrap">
              <div className="flex items-center gap-2 flex-shrink-0">
                <div className="w-6 h-6 rounded-md bg-gradient-to-br from-primary to-primary/70 text-primary-foreground flex items-center justify-center shadow-sm">
                  <FileText className="w-3 h-3" />
                </div>
                <span className="text-sm font-semibold tracking-tight hidden sm:inline">Sales</span>
                <div className="h-5 w-px bg-border hidden sm:block ml-1" />
              </div>
              <TabsList className="h-7 bg-muted/60 rounded-full p-0.5 gap-0.5 inline-flex w-auto flex-shrink-0">
                <TabsTrigger value="quotations" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Quotations"><ClipboardList className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="sales-orders" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Sales Orders"><ShoppingCart className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="project-completed" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Project Completed"><CheckCircle2 className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="invoices" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Invoices"><FileText className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="returns" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Returns"><RotateCcw className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="receipts" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Receipts"><ReceiptIcon className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="ledger" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="Ledger"><BookOpen className="w-3.5 h-3.5" /></TabsTrigger>
                <TabsTrigger value="all" className="h-6 px-2.5 rounded-full text-xs data-[state=active]:shadow-sm" title="All"><List className="w-3.5 h-3.5" /></TabsTrigger>
              </TabsList>
              <div className="ml-auto flex items-center gap-2 flex-shrink-0">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search..."
                  className="h-7 w-32 md:w-48 text-xs rounded-full"
                />
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="h-7 px-2.5 rounded-full text-xs relative">
                      <Filter className="w-3.5 h-3.5 sm:mr-1" />
                      <span className="hidden sm:inline">Filters</span>
                      {hasActiveFilters && (
                        <span className="ml-1 inline-flex items-center justify-center w-4 h-4 text-[10px] rounded-full bg-primary text-primary-foreground">•</span>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-auto max-w-[92vw] p-3">
                    <FilterBar showType={activeTab === "all"} />
                  </PopoverContent>
                </Popover>
                {(activeTab === "invoices" || activeTab === "sales-orders") && (
                  <Button variant="outline" size="sm" className="h-7 px-2.5 rounded-full text-xs" title="Import CSV" onClick={() => activeTab === "invoices" ? invoiceFileRef.current?.click() : soFileRef.current?.click()}>
                    <Upload className="w-3.5 h-3.5 sm:mr-1" />
                    <span className="hidden sm:inline">Import</span>
                  </Button>
                )}
                {activeTab !== "all" && (
                  <Button size="sm" className="h-7 px-2.5 text-xs rounded-full shadow-sm" onClick={handleNewClick}>
                    <Plus className="w-3.5 h-3.5 sm:mr-1" />
                    <span className="hidden sm:inline">New</span>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <h1 className="font-bold text-2xl truncate">Sales</h1>
                  <p className="text-muted-foreground text-sm">Manage sales orders, invoices, receipts and more</p>
                </div>
                <div className="flex items-center gap-2">
                  {(activeTab === "invoices" || activeTab === "sales-orders") && (
                    <Button variant="outline" size="sm" onClick={() => activeTab === "invoices" ? invoiceFileRef.current?.click() : soFileRef.current?.click()}>
                      <Upload className="w-4 h-4 mr-2" />
                      Import CSV
                    </Button>
                  )}
                  {activeTab !== "all" && (
                    <Button onClick={handleNewClick}>
                      <Plus className="w-4 h-4 mr-2" />
                      {newButtonLabel}
                    </Button>
                  )}
                </div>
              </div>

              <TabsList className="grid w-full grid-cols-7">
                <TabsTrigger value="quotations" className="flex items-center gap-2"><ClipboardList className="w-4 h-4" />Quotations</TabsTrigger>
                <TabsTrigger value="sales-orders" className="flex items-center gap-2"><ShoppingCart className="w-4 h-4" />Sales Orders</TabsTrigger>
                <TabsTrigger value="project-completed" className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />Project Completed</TabsTrigger>
                <TabsTrigger value="invoices" className="flex items-center gap-2"><FileText className="w-4 h-4" />Invoices</TabsTrigger>
                <TabsTrigger value="returns" className="flex items-center gap-2"><RotateCcw className="w-4 h-4" />Returns</TabsTrigger>
                <TabsTrigger value="receipts" className="flex items-center gap-2"><ReceiptIcon className="w-4 h-4" />Receipts</TabsTrigger>
                <TabsTrigger value="ledger" className="flex items-center gap-2"><BookOpen className="w-4 h-4" />Ledger</TabsTrigger>
                <TabsTrigger value="all" className="flex items-center gap-2"><List className="w-4 h-4" />All</TabsTrigger>
              </TabsList>

              {activeTab !== "project-completed" && FilterBar({ showType: activeTab === "all" })}
            </>
          )}
        </div>




        {/* Quotations Tab */}
        <TabsContent value="quotations">
          <div className="flex items-center justify-between gap-2 px-4 py-2">
            <Button variant="outline" size="sm" onClick={() => setSamplesOpen(true)}>
              <Bookmark className="w-4 h-4 mr-1" /> Sample Quotations ({quotationSamples.length})
            </Button>
            <span className="text-xs text-muted-foreground">{filteredQuotations.length} quotation(s)</span>
          </div>
          <div className="bg-card rounded-lg border">
            <div>
              <table className="w-full text-sm">
                <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Quotation #</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Valid Until</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Status</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pgQuotations.paginatedItems.map((q) => (
                    <tr key={q.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-medium">{q.number}</td>
                      <td className="px-4 py-3">{q.customer}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(q.date)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(q.dueDate)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(q.amount)}</td>
                      <td className="px-4 py-3 text-center"><Badge className={quotationStatusStyles[q.status] || ""}>{q.status}</Badge></td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button className="p-1.5 rounded hover:bg-muted transition-colors" title="View / Print" onClick={() => { setPreviewInvoice(q as unknown as Invoice); setView("preview"); }}><Eye className="w-4 h-4 text-muted-foreground" /></button>
                          {q.status !== "accepted" && q.status !== "rejected" && (
                            <button className="p-1.5 rounded hover:bg-success/10 transition-colors" title="Convert to Sales Order" onClick={() => handleConvertQuotationToSO(q)}>
                              <ArrowRight className="w-4 h-4 text-success" />
                            </button>
                          )}
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="Share on WhatsApp" aria-label={`Share ${q.number} on WhatsApp`} onClick={() => shareQuotationOnWhatsApp(q, quotationPhone(q), settings, { money: formatCurrency, date: formatDate })}><MessageCircle className="w-4 h-4 text-success" /></Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="Export to Excel" aria-label={`Export ${q.number} to Excel`} onClick={() => void downloadQuotationExcel(q, { name: settings.companyName, phone: settings.companyPhone }, { date: formatDate })}><FileSpreadsheet className="w-4 h-4 text-muted-foreground" /></Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="Save as sample" aria-label={`Save ${q.number} as sample`} onClick={() => { setSampleSource(q); setSampleNameInput(q.projectName || ""); }}><BookmarkPlus className="w-4 h-4 text-muted-foreground" /></Button>
                          <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Edit" onClick={() => { setEditQuotation(q); setView("quotation-form"); }}><Edit className="w-4 h-4 text-muted-foreground" /></button>
                          <ConfirmDeleteDialog onConfirm={() => handleDeleteQuotation(q.id)} title="Delete Quotation?" description={`Delete quotation ${q.number}?`} />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredQuotations.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No quotations found.</td></tr>}
                </tbody>
              </table>
            </div>
            <TablePagination currentPage={pgQuotations.currentPage} totalPages={pgQuotations.totalPages} totalItems={pgQuotations.totalItems} onPageChange={pgQuotations.goToPage} itemLabel="quotation" />
          </div>
        </TabsContent>

        {/* Sales Orders Tab */}
        <TabsContent value="sales-orders">
          <div className="flex items-center justify-end px-4 py-2">
            <span className="text-xs text-muted-foreground">{filteredSO.length} order(s)</span>
          </div>
          <div className="bg-card rounded-lg border">
            <div>
              <table className="w-full text-sm">
                <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Order #</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Delivery Date</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Status</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pgSO.paginatedItems.map((so) => (
                    <tr key={so.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-medium">{so.number}</td>
                      <td className="px-4 py-3">{so.customer}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(so.date)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(so.deliveryDate)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(so.amount)}</td>
                      <td className="px-4 py-3 text-center">
                        {(so.location || "main") === "store"
                          ? <Badge className="bg-amber-100 text-amber-800 border-0">Moved to Store</Badge>
                          : <Badge className={soStatusStyles[so.status]}>{so.status}</Badge>}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button className="p-1.5 rounded hover:bg-primary/10 transition-colors" title="Print with Prices" onClick={() => { setPreviewSO({ order: so, showPrices: true }); setView("so-preview"); }}><Printer className="w-4 h-4 text-primary" /></button>
                          <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Delivery Challan (no prices)" onClick={() => { setPreviewSO({ order: so, showPrices: false }); setView("so-preview"); }}><Eye className="w-4 h-4 text-muted-foreground" /></button>
                          {(so.location || "main") === "store" ? (
                            <span className="text-[11px] text-muted-foreground px-2" title="This order is in Store Sale Orders. Edit it from the Store tab.">Locked</span>
                          ) : (
                            <>
                              <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Edit" onClick={() => { setEditOrder(so); setView("form"); }}><Edit className="w-4 h-4 text-muted-foreground" /></button>
                              <button className="p-1.5 rounded hover:bg-primary/10 transition-colors" title="Move to Store Sale Orders" onClick={async () => { await upsertSalesOrder({ ...so, location: "store" }); toast.success(`${so.number} moved to Store Sale Orders`); }}><ArrowLeftRight className="w-4 h-4 text-primary" /></button>
                            </>
                          )}
                          <ConfirmDeleteDialog onConfirm={() => handleDeleteSO(so.id)} title="Delete Sales Order?" description={`Delete sales order ${so.number}?`} />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredSO.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No sales orders found.</td></tr>}
                </tbody>
              </table>
            </div>
            <TablePagination currentPage={pgSO.currentPage} totalPages={pgSO.totalPages} totalItems={pgSO.totalItems} onPageChange={pgSO.goToPage} itemLabel="order" />
          </div>
        </TabsContent>

        {/* Invoices Tab */}
        <TabsContent value="invoices">
          <div className="flex items-center justify-end px-4 py-2">
            <span className="text-xs text-muted-foreground">{filteredInvoices.length} invoice(s)</span>
          </div>
          <div className="bg-card rounded-lg border">
            <div>
              <table className="w-full text-sm">
                <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                  <tr className="border-b bg-muted/50">
                     <th className="text-left px-4 py-3 font-medium text-muted-foreground">Invoice #</th>
                     <th className="text-left px-4 py-3 font-medium text-muted-foreground">Doc No.</th>
                     <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                     <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                     <th className="text-left px-4 py-3 font-medium text-muted-foreground">Due Date</th>
                     <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                     <th className="text-right px-4 py-3 font-medium text-muted-foreground">Paid</th>
                     <th className="text-right px-4 py-3 font-medium text-muted-foreground">Remaining</th>
                     <th className="text-center px-4 py-3 font-medium text-muted-foreground">Status</th>
                     <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pgInvoices.paginatedItems.map((inv) => {
                    const { invoiceReceipts: invReceipts, totalPaid, remaining, overpaid } = getInvoicePaymentSummary(inv, receipts);
                    const isExpanded = expandedInvoice === inv.id;
                    return (
                      <React.Fragment key={inv.id}>
                        <tr className={`border-b last:border-0 hover:bg-muted/30 transition-colors ${isInvoicePinned(inv) ? "bg-primary/5" : ""}`}>
                          <td className="px-4 py-3 font-medium"><span className="inline-flex items-center gap-1.5">{isInvoicePinned(inv) && <Pin className="w-3.5 h-3.5 text-primary" aria-label="Pinned invoice" />}{inv.number}</span></td>
                          <td className="px-4 py-3 text-muted-foreground text-xs">{inv.documentNumber || "—"}</td>
                          <td className="px-4 py-3">
                            <Popover>
                              <PopoverTrigger asChild>
                                <button className="font-medium hover:text-primary hover:underline text-left flex items-center gap-1">
                                  {inv.customer}
                                  <ChevronDown className="w-3 h-3 text-muted-foreground" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent className="w-80 p-0" align="start" sideOffset={4}>
                                <div className="p-3 border-b bg-muted/50">
                                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">Products in {inv.number}</p>
                                  <p className="text-sm font-medium truncate">{inv.customer}</p>
                                </div>
                                <div className="max-h-[260px] overflow-y-auto">
                                  {inv.items.length === 0 ? (
                                    <p className="text-xs text-muted-foreground p-3 text-center">No products</p>
                                  ) : (
                                    <div className="divide-y">
                                      {inv.items.map((item, idx) => (
                                        <div key={idx} className="px-3 py-2 text-xs">
                                          <div className="flex justify-between items-start gap-2">
                                            <span className="font-medium line-clamp-2">{item.description}</span>
                                            <span className="shrink-0 text-muted-foreground">x{item.qty}</span>
                                          </div>
                                          <div className="flex justify-between mt-1 text-muted-foreground">
                                            <span>Rate: {formatCurrency(item.rate)}</span>
                                            <span>Amt: {formatCurrency(item.amount)}</span>
                                          </div>
                                          {item.adhocLines && item.adhocLines.length > 0 && (
                                            <div className="mt-1 pl-2 border-l-2 border-muted">
                                              {item.adhocLines.map((bi, bidx) => {
                                                const comp = inventory.find((i) => i.id === bi.itemId);
                                                return (
                                                  <div key={bidx} className="text-[10px] text-muted-foreground">
                                                    ↳ {comp ? `${comp.name} (${comp.sku})` : "Unknown"} x{bi.qty}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="p-2.5 border-t bg-muted/30 flex justify-between text-xs font-semibold">
                                  <span>Total</span>
                                  <span>{formatCurrency(inv.amount)}</span>
                                </div>
                              </PopoverContent>
                            </Popover>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{formatDate(inv.date)}</td>
                          <td className="px-4 py-3 text-muted-foreground">{formatDate(inv.dueDate)}</td>
                          <td className="px-4 py-3 text-right font-semibold">{formatCurrency(inv.amount)}</td>
                          <td className="px-4 py-3 text-right text-success font-medium">{formatCurrency(totalPaid)}</td>
                          <td className={`px-4 py-3 text-right font-medium ${remaining > 0 ? "text-warning" : "text-success"}`}>
                            {formatCurrency(remaining)}
                            {oldBalanceAmount(inv, inventory) > 0 && (
                              <div className="text-[10px] font-normal text-muted-foreground">
                                Old Balance: {formatCurrency(oldBalanceAmount(inv, inventory))}
                              </div>
                            )}
                            {overpaid > 0 && (
                              <div className="text-[10px] font-normal text-muted-foreground">Advance: {formatCurrency(overpaid)}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center"><Badge className={invoiceStatusStyles[inv.status]}>{inv.status}</Badge></td>
                          <td className="px-4 py-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <Button variant="ghost" size="icon" className="h-8 w-8" title={isInvoicePinned(inv) ? "Unpin invoice" : "Pin invoice"} aria-label={`${isInvoicePinned(inv) ? "Unpin" : "Pin"} ${inv.number}`} disabled={pinMutation.isPending} onClick={() => pinMutation.mutate({ id: inv.id, pinned: !isInvoicePinned(inv) })}>
                                {isInvoicePinned(inv) ? <PinOff className="w-4 h-4 text-primary" /> : <Pin className="w-4 h-4 text-muted-foreground" />}
                              </Button>
                              <button className="p-1.5 rounded hover:bg-muted transition-colors" title="View" onClick={() => { setPreviewInvoice(inv); setView("preview"); }}><Eye className="w-4 h-4 text-muted-foreground" /></button>
                              {inv.status !== "approved" && inv.status !== "paid" && (
                                <button className="p-1.5 rounded hover:bg-success/10 transition-colors" title="Approve — Deduct Stock" onClick={() => handleApproveInvoice(inv)}><CheckCircle className="w-4 h-4 text-success" /></button>
                              )}
                              <button className="p-1.5 rounded hover:bg-success/10 transition-colors" title="Receive Payment" onClick={() => { setReceivePaymentInvoice(inv); setView("form-receipt-for-invoice"); }}><CreditCard className="w-4 h-4 text-primary" /></button>
                              <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Payment History" onClick={() => setExpandedInvoice(isExpanded ? null : inv.id)}>
                                {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                              </button>
                              <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Edit" onClick={() => { setEditInvoice(inv); setView("form"); }}><Edit className="w-4 h-4 text-muted-foreground" /></button>
                              <ConfirmDeleteDialog onConfirm={() => handleDeleteInvoice(inv.id)} title="Delete Invoice?" description={`Delete invoice ${inv.number}?`} />
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr>
                            <td colSpan={10} className="px-4 py-2 bg-muted/20">
                              <div className="text-xs space-y-1">
                                <p className="font-semibold text-muted-foreground mb-1">Payment History for {inv.number}</p>
                                {invReceipts.length > 0 ? invReceipts.map((r) => (
                                  <div key={r.id} className="flex items-center justify-between py-1 border-b border-dashed last:border-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-medium">{r.number}</span>
                                      <span className="text-muted-foreground">{formatDate(r.date)}</span>
                                      <Badge variant="outline" className="text-[10px] h-4">{r.paymentMethod}</Badge>
                                    </div>
                                    <span className="font-medium text-success">{formatCurrency(r.amount)}</span>
                                  </div>
                                )) : <p className="text-muted-foreground py-1">No payments received yet</p>}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  {filteredInvoices.length === 0 && <tr><td colSpan={10} className="text-center py-8 text-muted-foreground">No invoices found.</td></tr>}
                </tbody>
              </table>
            </div>
            <TablePagination currentPage={pgInvoices.currentPage} totalPages={pgInvoices.totalPages} totalItems={pgInvoices.totalItems} onPageChange={pgInvoices.goToPage} itemLabel="invoice" />
          </div>
        </TabsContent>

        {/* Returns Tab */}
        <TabsContent value="returns">
          {(() => {
            const returnInvoices = invoices.filter((inv) => inv.isReturn);
            const filteredReturns = returnInvoices.filter((i) => matchCustomer(i.customer) && isInDateRange(i.date) && matchSearchFields(i.number, i.customer, i.returnedFrom || "", i.notes || ""));
            return (
              <>
                <div className="flex items-center justify-end px-4 py-2">
                  <span className="text-xs text-muted-foreground">{filteredReturns.length} return(s)</span>
                </div>
                <div className="bg-card rounded-lg border">
                  <div>
                    <table className="w-full text-sm">
                      <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                        <tr className="border-b bg-muted/50">
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground">Return #</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground">Original Invoice</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                          <th className="text-center px-4 py-3 font-medium text-muted-foreground">Type</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground">Items</th>
                          <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredReturns.map((ret) => {
                          const isExchange = ret.notes?.toLowerCase().includes("exchange");
                          return (
                            <tr key={ret.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                              <td className="px-4 py-3 font-medium">{ret.number}</td>
                              <td className="px-4 py-3 text-muted-foreground">{ret.returnedFrom || "—"}</td>
                              <td className="px-4 py-3">{ret.customer}</td>
                              <td className="px-4 py-3 text-muted-foreground">{formatDate(ret.date)}</td>
                              <td className="px-4 py-3 text-right font-semibold text-destructive">{formatCurrency(ret.amount)}</td>
                              <td className="px-4 py-3 text-center">
                                <Badge variant="outline" className={isExchange ? "border-primary text-primary" : "border-destructive text-destructive"}>
                                  {isExchange ? <><ArrowLeftRight className="w-3 h-3 mr-1 inline" />Exchange</> : <><RotateCcw className="w-3 h-3 mr-1 inline" />Return</>}
                                </Badge>
                              </td>
                              <td className="px-4 py-3 text-xs text-muted-foreground max-w-[200px] truncate">
                                {ret.items.map((i) => `${i.description} x${Math.abs(i.qty)}`).join(", ")}
                              </td>
                              <td className="px-4 py-3 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button className="p-1.5 rounded hover:bg-muted transition-colors" title="View" onClick={() => { setPreviewInvoice(ret); setView("preview"); }}>
                                    <Eye className="w-4 h-4 text-muted-foreground" />
                                  </button>
                                  <ConfirmDeleteDialog onConfirm={() => handleDeleteInvoice(ret.id)} title="Delete Return?" description={`Delete return ${ret.number}?`} />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredReturns.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No returns found. Click "New Return" to process a return or exchange.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            );
          })()}
        </TabsContent>

        <TabsContent value="receipts">
          <div className="flex items-center justify-end px-4 py-2">
            <span className="text-xs text-muted-foreground">{filteredReceipts.length} receipt(s)</span>
          </div>
          <div className="bg-card rounded-lg border">
            <div>
              <table className="w-full text-sm">
                <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Receipt #</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Invoice</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Payment</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pgReceipts.paginatedItems.map((r: any) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-medium">
                        {r.number}
                        {r._isBulk && <Badge className="ml-2 bg-primary/10 text-primary border-0 text-[10px]">Bulk × {r._allocations.length}</Badge>}
                      </td>
                      <td className="px-4 py-3">{r.customer}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(r.date)}</td>
                      <td className="px-4 py-3 text-muted-foreground text-xs max-w-xs">
                        {r._isBulk ? (
                          <div className="space-y-0.5">
                            {r._allocations.map((a: Receipt) => (
                              <div key={a.id} className="flex justify-between gap-3">
                                <span className="font-medium">{a.invoiceNumber}</span>
                                <span className="text-success">{formatCurrency(Number(a.amount) || 0)}</span>
                              </div>
                            ))}
                          </div>
                        ) : r.invoiceNumber}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(r.amount)}</td>
                      <td className="px-4 py-3 text-center"><Badge className="bg-primary/10 text-primary hover:bg-primary/20 border-0">{r.paymentMethod}</Badge></td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button className="p-1.5 rounded hover:bg-muted transition-colors" title="View Details" onClick={() => setViewReceipt(r)}><Eye className="w-4 h-4 text-muted-foreground" /></button>
                          {!r._isBulk && <button className="p-1.5 rounded hover:bg-muted transition-colors" title="Edit" onClick={() => { setEditReceipt(r); setView("form"); }}><Edit className="w-4 h-4 text-muted-foreground" /></button>}
                          <ConfirmDeleteDialog onConfirm={async () => { for (const a of (r._allocations || [r])) { await handleDeleteReceipt(a.id); } }} title="Delete Receipt?" description={r._isBulk ? `Delete bulk receipt ${r.number} (${r._allocations.length} allocations)?` : `Delete receipt ${r.number}?`} />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredReceipts.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No receipts found.</td></tr>}
                </tbody>
              </table>
            </div>
            <TablePagination currentPage={pgReceipts.currentPage} totalPages={pgReceipts.totalPages} totalItems={pgReceipts.totalItems} onPageChange={pgReceipts.goToPage} itemLabel="receipt" />
          </div>
        </TabsContent>

        {/* Project Completed Tab (Completed Projects) */}
        <TabsContent value="project-completed">
          <div className="p-2"><CompletedSites /></div>
        </TabsContent>

        {/* Customer-wise Ledger Tab */}
        <TabsContent value="ledger">
          <CustomerLedgerTab invoices={invoices} receipts={receipts} ledger={ledger} accounts={cloudAccounts as any} />
        </TabsContent>

        {/* Sales All Tab */}
        <TabsContent value="all">
          <div className="flex items-center justify-end px-4 py-2">
            <span className="text-xs text-muted-foreground">{allSalesData.length} record(s)</span>
          </div>
          <div className="bg-card rounded-lg border">
            <div>
              <table className="w-full text-sm">
                <thead className="sticky z-10 bg-background" style={{ top: theadTop }}>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Type</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">#</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Customer</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pgAll.paginatedItems.map((item) => (
                    <tr key={`${item.type}-${item.id}`} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-xs">{item.type}</Badge>
                      </td>
                      <td className="px-4 py-3 font-medium">{item.number}</td>
                      <td className="px-4 py-3">{item.customer}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(item.date)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(item.amount)}</td>
                      <td className="px-4 py-3 text-center"><Badge className={item.statusStyle}>{item.status}</Badge></td>
                    </tr>
                  ))}
                  {allSalesData.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">No sales data found.</td></tr>}
                </tbody>
              </table>
            </div>
            <TablePagination currentPage={pgAll.currentPage} totalPages={pgAll.totalPages} totalItems={pgAll.totalItems} onPageChange={pgAll.goToPage} itemLabel="record" />
          </div>
        </TabsContent>
      </Tabs>

      {/* Receipt Details Dialog */}
      <AlertDialog open={!!viewReceipt} onOpenChange={(open) => { if (!open) setViewReceipt(null); }}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ReceiptIcon className="w-5 h-5 text-primary" /> Receipt {viewReceipt?.number}
              {viewReceipt?._isBulk && <Badge className="bg-primary/10 text-primary border-0 text-[10px]">Bulk × {viewReceipt._allocations?.length}</Badge>}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div><span className="text-muted-foreground block text-xs">Customer</span><span className="font-medium">{viewReceipt?.customer}</span></div>
                  <div><span className="text-muted-foreground block text-xs">Date</span><span className="font-medium">{viewReceipt ? formatDate(viewReceipt.date) : ""}</span></div>
                  <div><span className="text-muted-foreground block text-xs">Payment Method</span><span className="font-medium">{viewReceipt?.paymentMethod || "—"}</span></div>
                  <div><span className="text-muted-foreground block text-xs">Reference</span><span className="font-medium">{viewReceipt?.reference || "—"}</span></div>
                </div>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Invoice</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(viewReceipt?._isBulk ? viewReceipt._allocations || [] : viewReceipt ? [viewReceipt] : []).map((a) => (
                        <tr key={a.id} className="border-t">
                          <td className="px-3 py-2 font-medium">{a.invoiceNumber || "—"}</td>
                          <td className="px-3 py-2 text-right text-success font-semibold">{formatCurrency(Number(a.amount) || 0)}</td>
                        </tr>
                      ))}
                      <tr className="border-t bg-muted/30">
                        <td className="px-3 py-2 font-semibold">Total Received</td>
                        <td className="px-3 py-2 text-right font-bold">{formatCurrency(viewReceipt?.amount || 0)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {viewReceipt?.notes && (
                  <div><span className="text-muted-foreground block text-xs">Notes</span><p className="text-xs whitespace-pre-wrap">{viewReceipt.notes}</p></div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            {viewReceipt && !viewReceipt._isBulk && (
              <AlertDialogAction onClick={() => { setEditReceipt(viewReceipt); setViewReceipt(null); setView("form"); }}>
                Edit Receipt
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation Dialog for SO → Invoice */}
      <AlertDialog open={!!confirmApproveSO} onOpenChange={(open) => { if (!open) setConfirmApproveSO(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Convert to Invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to approve <strong>{confirmApproveSO?.number}</strong> and convert it to an Invoice? 
              This will deduct inventory stock and create a new invoice for <strong>{confirmApproveSO?.customer}</strong>.
              {confirmApproveSO?.advancePayment && confirmApproveSO.advancePayment > 0 && (
                <> A receipt of <strong>{formatCurrency(confirmApproveSO.advancePayment)}</strong> (advance payment) will also be created.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmApproveSO) { handleApproveSO(confirmApproveSO); setConfirmApproveSO(null); } }}>
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
