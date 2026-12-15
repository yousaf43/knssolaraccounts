import React, { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Plus, Trash2, X, UserPlus, ChevronsUpDown, Check, BookmarkPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { ProductPickerWithBundle, type AdhocBundleLine } from "@/components/ProductPickerWithBundle";
import { HighlightText } from "@/components/HighlightText";
import { BundleItemsRow } from "@/components/BundleItemsRow";
import { useSettings } from "@/contexts/SettingsContext";
import type { Account } from "@/data/defaultAccounts";
import type { Invoice, InvoiceItem, Customer, InventoryItem, Receipt, Quotation } from "@/data/mockData";
import { getInvoicePaymentSummary } from "@/utils/invoicePayments";
import { getAdhocBundleValue } from "@/lib/adhocBundle";
import { useFormDraft } from "@/hooks/useFormDraft";
import type { DraftKind } from "@/lib/drafts";
import { quotationCapacity, sampleFromQuotation, sampleSeed, type QuotationSample } from "@/lib/quotationTools";

export type InvoiceLedgerOption = { account: string; amount: number };

type Props = {
  customers: Customer[];
  inventory?: InventoryItem[];
  onSave: (
    invoice: Invoice,
    advanceAmount?: number,
    advanceMethod?: string,
    advanceRef?: string,
    ledger?: InvoiceLedgerOption | null,
  ) => void;
  onCancel: () => void;
  editInvoice?: Invoice | null;
  nextNumber: string;
  onAddCustomer?: (customer: Customer) => void;
  accounts?: Account[];
  receipts?: Receipt[];
  /** Existing ledger link for this invoice (edit mode). */
  initialLedger?: InvoiceLedgerOption | null;
  /** Which draft bucket this form writes to ("invoice" by default). */
  draftKind?: DraftKind;
  /** Previously auto-saved form state to resume from. */
  initialDraft?: Record<string, unknown> | null;
  /** Saved sample quotations the user can start from (quotation form only). */
  samples?: QuotationSample[];
  /** Saves the current items and pricing as a reusable sample. */
  onSaveSample?: (sample: QuotationSample) => Promise<boolean> | boolean;
  initialSampleId?: string;
};


type InvoiceDraftData = {
  customNumber: string;
  documentNumber: string;
  projectName: string;
  systemCapacityKw: string;
  salesExecutivePhone: string;
  customer: string;
  selectedCustomerId: string;
  date: string;
  dueDate: string;
  status: Invoice["status"] | Quotation["status"];
  tax: number;
  discount: number;
  notes: string;
  items: InvoiceItem[];
  advanceAmount: number;
  advanceMethod: string;
  advanceRef: string;
};

export function InvoiceForm({ customers, inventory = [], onSave, onCancel, editInvoice, nextNumber, onAddCustomer, accounts: propAccounts, receipts = [], initialLedger = null, draftKind = "invoice", initialDraft = null, samples, onSaveSample, initialSampleId }: Props) {
  const { formatCurrency, formatDate } = useSettings();
  const accounts = propAccounts || [];
  const draft = (initialDraft || undefined) as Partial<InvoiceDraftData> | undefined;
  const [customNumber, setCustomNumber] = useState(draft?.customNumber ?? editInvoice?.number ?? "");
  const [documentNumber, setDocumentNumber] = useState(draft?.documentNumber ?? editInvoice?.documentNumber ?? "");
  const [projectName, setProjectName] = useState(draft?.projectName ?? editInvoice?.projectName ?? "");
  const [systemCapacityKw, setSystemCapacityKw] = useState(String(draft?.systemCapacityKw ?? editInvoice?.systemCapacityKw ?? ""));
  const [salesExecutivePhone, setSalesExecutivePhone] = useState(draft?.salesExecutivePhone ?? editInvoice?.salesExecutivePhone ?? "");
  const [customer, setCustomer] = useState(draft?.customer ?? editInvoice?.customer ?? "");
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(() => {
    if (draft?.selectedCustomerId !== undefined) return draft.selectedCustomerId;
    if (!editInvoice?.customer) return "";
    return customers.find(c => c.name === editInvoice.customer)?.id || "";
  });
  const [date, setDate] = useState(draft?.date ?? editInvoice?.date ?? new Date().toISOString().split("T")[0]);
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? editInvoice?.dueDate ?? "");
  const [status, setStatus] = useState<Invoice["status"] | Quotation["status"]>(draft?.status ?? editInvoice?.status ?? (draftKind === "quotation" ? "draft" : "pending"));
  const [tax, setTax] = useState(draft?.tax ?? editInvoice?.tax ?? 0);
  const [discount, setDiscount] = useState(draft?.discount ?? editInvoice?.discount ?? 0);
  const [notes, setNotes] = useState(draft?.notes ?? editInvoice?.notes ?? "");
  const [items, setItems] = useState<InvoiceItem[]>(
    draft?.items ?? editInvoice?.items ?? [{ description: "", qty: 1, rate: 0, amount: 0 }]
  );
  const isQuotation = draftKind === "quotation";
  const docWord = isQuotation ? "Quotation" : "Invoice";
  const [activeSampleId, setActiveSampleId] = useState(initialSampleId);
  const activeSample = samples?.find(x => x.id === activeSampleId);
  const [sampleName, setSampleName] = useState("");
  const [sampleOpen, setSampleOpen] = useState(false);
  const loadSample = (id: string) => {
    const sample = samples?.find((x) => x.id === id);
    if (!sample) return;
    const seed = sampleSeed(sample);
    setActiveSampleId(sample.id);
    setItems(seed.items.length ? seed.items : [{ description: "", qty: 1, rate: 0, amount: 0 }]);
    setNotes(seed.notes); setTax(seed.tax); setDiscount(seed.discount);
    setProjectName(seed.projectName);
    setSystemCapacityKw(String(seed.systemCapacityKw ?? ""));
  };
  const saveAsSample = async () => {
    if (!sampleName.trim() || !onSaveSample) return;
    const saved = await onSaveSample(sampleFromQuotation(sampleName, { projectName, systemCapacityKw: quotationCapacity(systemCapacityKw), items, notes, tax, discount }));
    if (saved) { setSampleName(""); setSampleOpen(false); }
  };
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickCompany, setQuickCompany] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickCNIC, setQuickCNIC] = useState("");
  const [quickEmail, setQuickEmail] = useState("");
  const [advanceAmount, setAdvanceAmount] = useState(draft?.advanceAmount ?? 0);
  const [advanceMethod, setAdvanceMethod] = useState(draft?.advanceMethod ?? "Cash on Hand");
  const [advanceRef, setAdvanceRef] = useState(draft?.advanceRef ?? "");
  const [paymentMode, setPaymentMode] = useState("");
  // --- Ledger option ---
  const [addToLedger, setAddToLedger] = useState<boolean>(!!initialLedger);
  const [ledgerAccount, setLedgerAccount] = useState<string>(initialLedger?.account || "");
  const [ledgerAmount, setLedgerAmount] = useState<string>(initialLedger ? String(initialLedger.amount) : "");

  // Build payment options from accounts (unique key using id)
  const paymentOptions = useMemo(() => {
    if (accounts.length > 0) {
      return accounts.map(a => ({
        value: `${a.name}||${a.accountTitle}||${a.id}`,
        label: a.accountTitle ? `${a.name} — ${a.accountTitle}` : a.name,
        displayName: a.name,
      }));
    }
    return [
      { value: "Cash on Hand||Cash on Hand||default", label: "Cash on Hand", displayName: "Cash on Hand" },
      { value: "Bank Transfer||Bank Transfer||default2", label: "Bank Transfer", displayName: "Bank Transfer" },
      { value: "Online||Online||default3", label: "Online", displayName: "Online" },
      { value: "Cheque||Cheque||default4", label: "Cheque", displayName: "Cheque" },
    ];
  }, [accounts]);

  // Extract display name from encoded value
  const getPaymentDisplayName = (encoded: string) => encoded.split("||")[0];

  const handleQuickAddCustomer = () => {
    if (!quickName.trim() || !quickCompany.trim()) return;
    const newCustomer: Customer = {
      id: crypto.randomUUID(),
      name: quickName.trim(),
      company: quickCompany.trim(),
      email: "",
      phone: quickPhone.trim(),
      address: [quickCNIC.trim() ? `CNIC: ${quickCNIC.trim()}` : "", quickEmail.trim()].filter(Boolean).join(" | "),
      totalBilled: 0,
      outstanding: 0,
    };
    onAddCustomer?.(newCustomer);
    setCustomer(newCustomer.name);
    setSelectedCustomerId(newCustomer.id);
    setShowQuickAdd(false);
    setQuickName(""); setQuickCompany(""); setQuickPhone(""); setQuickCNIC(""); setQuickEmail("");
  };

  const selectInventoryItem = (index: number, itemId: string) => {
    const invItem = inventory.find((i) => i.id === itemId);
    if (!invItem) return;
    const qty = items[index]?.qty || 1;

    // If bundle, calculate rate from component prices
    if (invItem.productType === "bundle" && invItem.bundleItems?.length) {
      const bundlePrices = invItem.bundleItems.map(bi => ({
        itemId: bi.itemId,
        price: bi.price ?? inventory.find(i => i.id === bi.itemId)?.salePrice ?? 0,
      }));
      const rate = invItem.bundleItems.reduce((sum, bi) => {
        const p = bundlePrices.find(bp => bp.itemId === bi.itemId)?.price ?? 0;
        return sum + p * bi.qty;
      }, 0);
      setItems((prev) => {
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          inventoryItemId: itemId,
          description: invItem.name,
          rate,
          discount: 0,
          amount: qty * rate,
          bundleItemPrices: bundlePrices,
        };
        return updated;
      });
    } else {
      const rate = invItem.salePrice || invItem.price;
      const itemDiscount = invItem.saleDiscount || 0;
      const discountedRate = rate - (rate * itemDiscount / 100);
      setItems((prev) => {
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          inventoryItemId: itemId,
          description: invItem.name,
          rate,
          discount: itemDiscount,
          amount: qty * discountedRate,
        };
        return updated;
      });
    }
  };

  const recalcBundleRate = (item: InvoiceItem, prices: { itemId: string; price: number; qty?: number }[]) => {
    const invItem = inventory.find(i => i.id === item.inventoryItemId);
    if (!invItem?.bundleItems) return;
    const newRate = invItem.bundleItems.reduce((sum, bi) => {
      const override = prices.find(bp => bp.itemId === bi.itemId);
      const p = override?.price ?? (bi.price ?? inventory.find(i => i.id === bi.itemId)?.salePrice ?? 0);
      const q = override?.qty !== undefined ? override.qty : bi.qty;
      return sum + p * q;
    }, 0);
    item.rate = newRate;
    const disc = Number(item.discount || 0);
    item.amount = item.qty * (newRate - (newRate * disc / 100));
  };

  const handleBundlePriceChange = (lineIndex: number, subItemId: string, price: number) => {
    setItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[lineIndex] };
      const prices = [...(item.bundleItemPrices || [])];
      const idx = prices.findIndex(p => p.itemId === subItemId);
      if (idx >= 0) prices[idx] = { ...prices[idx], price };
      else prices.push({ itemId: subItemId, price });
      item.bundleItemPrices = prices;
      recalcBundleRate(item, prices);
      updated[lineIndex] = item;
      return updated;
    });
  };

  const handleBundleQtyChange = (lineIndex: number, subItemId: string, qty: number) => {
    setItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[lineIndex] };
      const prices = [...(item.bundleItemPrices || [])];
      const idx = prices.findIndex(p => p.itemId === subItemId);
      if (idx >= 0) prices[idx] = { ...prices[idx], qty };
      else {
        const invItem = inventory.find(i => i.id === item.inventoryItemId);
        const bi = invItem?.bundleItems?.find(b => b.itemId === subItemId);
        prices.push({ itemId: subItemId, price: bi?.price ?? inventory.find(i => i.id === subItemId)?.salePrice ?? 0, qty });
      }
      item.bundleItemPrices = prices;
      recalcBundleRate(item, prices);
      updated[lineIndex] = item;
      return updated;
    });
  };

  const updateItem = (index: number, field: keyof InvoiceItem, value: string | number) => {
    setItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };
      if (field === "qty" || field === "rate" || field === "discount") {
        const disc = Number(item.discount || 0);
        const rate = Number(item.rate);
        const discountedRate = rate - (rate * disc / 100);
        item.amount = Number(item.qty) * discountedRate;
      }
      updated[index] = item;
      return updated;
    });
  };

  const addItem = () => setItems((prev) => [...prev, { description: "", qty: 1, rate: 0, amount: 0 }]);
  const removeItem = (i: number) => setItems((prev) => prev.filter((_, idx) => idx !== i));

  const buildAdhocBundleItem = (
    result: import("@/components/ProductPickerWithBundle").AdhocBundleResult,
    base?: InvoiceItem,
  ): InvoiceItem => {
    const { title, description, lines } = result;
    const linesTotal = lines.reduce((sum, l) => sum + l.qty * l.rate, 0);
    // Keep the original line rate when the components carry no pricing
    // (legacy bundles priced as a lump sum).
    const rate = linesTotal > 0 ? linesTotal : Number(base?.rate || 0);
    // Only user-typed title/description go into the printed details
    const fullDescription = [title, description]
      .map((t) => (t ?? "").trim())
      .filter(Boolean)
      .join("\n");
    const qty = base?.qty && base.qty > 0 ? base.qty : 1;
    const discount = Number(base?.discount || 0);
    const amount = qty * (rate - (rate * discount) / 100);
    return {
      bundleTitle: title,
      bundleDescription: description,
      adhocLines: lines.map((l) => ({ ...l })),
      description: fullDescription,
      qty,
      rate,
      amount,
      discount,
    };
  };

  const insertAdhocBundle = (index: number, result: import("@/components/ProductPickerWithBundle").AdhocBundleResult) => {
    setItems((prev) => {
      const bundled = buildAdhocBundleItem(result);
      const current = prev[index];
      const isEmpty = current && !current.description && !current.inventoryItemId && !current.rate;
      const next = [...prev];
      if (isEmpty) next.splice(index, 1, bundled);
      else next.splice(index + 1, 0, bundled);
      return next;
    });
  };

  const updateAdhocBundle = (index: number, result: import("@/components/ProductPickerWithBundle").AdhocBundleResult) => {
    setItems((prev) => {
      const next = [...prev];
      if (!next[index]) return prev;
      next[index] = buildAdhocBundleItem(result, next[index]);
      return next;
    });
  };



  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const discountAmount = discount;
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxAmount = afterDiscount * (tax / 100);
  const total = afterDiscount + taxAmount;

  // ---- Auto-save draft (crash / accidental close protection) ----
  const draftData: InvoiceDraftData = {
    customNumber, documentNumber, projectName, systemCapacityKw, salesExecutivePhone, customer, selectedCustomerId,
    date, dueDate, status, tax, discount, notes, items,
    advanceAmount, advanceMethod, advanceRef,
  };
  const hasContent =
    !!customer.trim() ||
    !!projectName.trim() ||
    (isQuotation && (!!systemCapacityKw || !!salesExecutivePhone.trim())) ||
    !!notes.trim() ||
    items.some((i) => (i.description || "").trim() || Number(i.rate) > 0);
  const draftLabel = customNumber.trim() || editInvoice?.number || nextNumber;
  const { savedAt, discard: discardDraft } = useFormDraft({
    id: `${draftKind}:${editInvoice?.id || "new"}`,
    kind: draftKind,
    label: draftLabel,
    summary: [customer.trim() || "No customer", formatCurrency(total)].join(" • "),
    data: draftData as unknown as Record<string, unknown>,
    isEmpty: !hasContent,
  });

  const handleCancel = () => {
    discardDraft();
    onCancel();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer.trim() || !date || !dueDate || items.length === 0) return;

    const validItems = items.filter((i) => i.description.trim() && i.qty > 0 && i.rate > 0);
    if (validItems.length === 0) return;

    discardDraft();
    onSave({
      id: editInvoice?.id || crypto.randomUUID(),
      number: customNumber.trim() || nextNumber,
      documentNumber: documentNumber.trim() || undefined,
      projectName: projectName.trim() || undefined,
      ...(isQuotation ? { systemCapacityKw: quotationCapacity(systemCapacityKw), salesExecutivePhone: salesExecutivePhone.trim() } : {}),
      customer: customer.trim(),
      date,
      dueDate,
      amount: total,
      status: status as Invoice["status"],
      items: validItems,
      notes: notes.trim(),
      tax,
      discount,
    }, advanceAmount > 0 ? advanceAmount : undefined, getPaymentDisplayName(advanceMethod), advanceRef.trim() || undefined,
      addToLedger
        ? {
            account: ledgerAccount || paymentOptions[0]?.displayName || "Cash on Hand",
            amount: ledgerAmount.trim() !== "" ? Number(ledgerAmount) : total,
          }
        : null);
  };

  const hasInventory = inventory.length > 0;


  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold">{editInvoice ? `Edit ${docWord}` : `New ${docWord}`}</h2>
          {savedAt && (
            <span className="text-xs text-muted-foreground">
              Draft saved {new Date(savedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={handleCancel}>
          <X className="w-5 h-5" />
        </Button>
      </div>

      {isQuotation && (samples || onSaveSample) && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-3">
          <div className="min-w-[220px] flex-1">
            <Label>Start from a sample quotation</Label>
            <Select value="" onValueChange={loadSample} disabled={!samples?.length}>
              <SelectTrigger className="mt-1 bg-background" aria-label="Load sample quotation">
                <SelectValue placeholder={samples?.length ? "Choose a sample to fill the items" : "No samples saved yet"} />
              </SelectTrigger>
              <SelectContent>
                {(samples || []).map((x) => (
                  <SelectItem key={x.id} value={x.id}>{x.name} ({x.items.length} item{x.items.length === 1 ? "" : "s"})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {onSaveSample && activeSample && (
            <Button type="button" variant="outline" onClick={() => void onSaveSample(sampleFromQuotation(activeSample.name, { projectName, systemCapacityKw: quotationCapacity(systemCapacityKw), items, notes, tax, discount }, activeSample.id))}>
              <BookmarkPlus className="w-4 h-4 mr-1" /> Update sample
            </Button>
          )}
          {onSaveSample && (
            <Popover open={sampleOpen} onOpenChange={setSampleOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline"><BookmarkPlus className="w-4 h-4 mr-1" /> Save as sample</Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 space-y-2">
                <Label htmlFor="sample-name">Sample name</Label>
                <Input id="sample-name" value={sampleName} onChange={(e) => setSampleName(e.target.value)} placeholder="e.g. 5kW Hybrid System"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void saveAsSample(); } }} />
                <p className="text-[11px] text-muted-foreground">Saves the items, rates, notes, tax and discount. Customer and dates are not saved.</p>
                <Button type="button" size="sm" className="w-full" disabled={!sampleName.trim() || !items.some((i) => (i.description || "").trim())} onClick={() => void saveAsSample()}>Save sample</Button>
              </PopoverContent>
            </Popover>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <Label>{docWord} Number</Label>
          <Input value={editInvoice?.number || nextNumber} readOnly disabled className="mt-1 bg-muted/50" />
          <p className="mt-1 text-[11px] text-muted-foreground">Auto-generated and locked</p>
        </div>
        <div>
          <Label>Document Number</Label>
          <Input value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} placeholder="e.g. DOC-001" className="mt-1" />
        </div>
        <div className="md:col-span-2">
          <Label>Project Name</Label>
          <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. Solar Panel Installation - Phase 1" className="mt-1" />
        </div>
        {isQuotation && (
          <>
            <div>
              <Label htmlFor="quotation-capacity">System Capacity (kW)</Label>
              <Input id="quotation-capacity" type="number" min="0.001" step="any" value={systemCapacityKw} onChange={(e) => setSystemCapacityKw(e.target.value)} placeholder="e.g. 10" className="mt-1" />
            </div>
            <div>
              <Label htmlFor="quotation-executive-phone">Sales Executive Contact</Label>
              <Input id="quotation-executive-phone" type="tel" value={salesExecutivePhone} onChange={(e) => setSalesExecutivePhone(e.target.value)} placeholder="Executive phone number" maxLength={50} className="mt-1" />
            </div>
          </>
        )}
        <div className="md:col-span-2">
          <Label>Customer *</Label>
          <div className="flex gap-2 mt-1">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" role="combobox" className="flex-1 justify-between font-normal">
                  {(() => {
                    const sel = selectedCustomerId ? customers.find(c => c.id === selectedCustomerId) : customers.find(c => c.name === customer);
                    return sel ? `${sel.name}${sel.company ? ` (${sel.company})` : ""}` : (customer || "Select customer");
                  })()}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[400px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Search customer..." value={customerSearch} onValueChange={setCustomerSearch} />
                  <CommandList>
                    <CommandEmpty>No customer found.</CommandEmpty>
                    <CommandGroup>
                      {customers.map((c) => (
                        <CommandItem key={c.id} value={`${c.id} ${c.name} ${c.company}`} onSelect={() => { setCustomer(c.name); setSelectedCustomerId(c.id); }}>
                          <Check className={cn("mr-2 h-4 w-4", selectedCustomerId === c.id ? "opacity-100" : "opacity-0")} />
                          <span className="min-w-0 flex-1 truncate whitespace-nowrap">
                            <HighlightText text={c.name} query={customerSearch} />
                            {c.company ? <span className="text-muted-foreground"> ({<HighlightText text={c.company} query={customerSearch} />})</span> : null}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {onAddCustomer && (
              <Button type="button" variant="outline" size="icon" onClick={() => setShowQuickAdd(!showQuickAdd)} title="Add new customer">
                <UserPlus className="w-4 h-4" />
              </Button>
            )}
          </div>
          {showQuickAdd && (
            <div className="mt-2 p-3 border rounded-lg bg-muted/30 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Quick Add Customer</p>
              <Input value={quickName} onChange={e => setQuickName(e.target.value)} placeholder="Name *" className="h-8" />
              <Input value={quickCompany} onChange={e => setQuickCompany(e.target.value)} placeholder="Company *" className="h-8" />
              <Input value={quickPhone} onChange={e => setQuickPhone(e.target.value)} placeholder="Phone Number *" className="h-8" />
              <Input value={quickCNIC} onChange={e => setQuickCNIC(e.target.value)} placeholder="CNIC / ID Card Number" className="h-8" />
              <Input value={quickEmail} onChange={e => setQuickEmail(e.target.value)} placeholder="Address" className="h-8" />
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowQuickAdd(false)}>Cancel</Button>
                <Button type="button" size="sm" onClick={handleQuickAddCustomer}>Add</Button>
              </div>
            </div>
          )}
        </div>
        <div>
          <Label>{docWord} Date *</Label>
          <DateInput value={date} onChange={(v) => setDate(v)} className="mt-1" required />
        </div>
        <div>
          <Label>{isQuotation ? "Valid Until" : "Due Date"} *</Label>
          <DateInput value={dueDate} onChange={(v) => setDueDate(v)} className="mt-1" required />
        </div>
        <div>
          <Label>Status</Label>
          <Select value={status} onValueChange={(v) => setStatus(v as Invoice["status"] | Quotation["status"])}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {isQuotation ? <>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="sent">Sent</SelectItem>
                <SelectItem value="accepted">Accepted</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </> : <>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
              </>}
            </SelectContent>
          </Select>
        </div>
         <div>
          <Label>Tax Rate (%)</Label>
          <Input type="number" min={0} max={100} value={tax} onChange={(e) => setTax(Number(e.target.value))} className="mt-1" />
        </div>
        <div>
          <Label>Discount (Amount)</Label>
          <Input type="number" min={0} step={0.01} value={discount} onChange={(e) => setDiscount(Number(e.target.value))} placeholder="0.00" className="mt-1" />
        </div>
        <div>
          <Label>Payment Mode</Label>
          <Select value={paymentMode} onValueChange={setPaymentMode}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {paymentOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Line Items */}
      <div>
        <Label className="mb-2 block">Line Items</Label>
        <div className="bg-muted/30 rounded-lg border overflow-visible">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                {hasInventory && <th className="text-left px-3 py-2 font-medium text-muted-foreground w-[240px]">Product</th>}
                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Description</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground w-20">Qty</th>
                {hasInventory && <th className="text-center px-3 py-2 font-medium text-muted-foreground w-20">Stock</th>}
                <th className="text-right px-3 py-2 font-medium text-muted-foreground w-28">Rate</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground w-20">Disc%</th>
                <th className="text-right px-3 py-2 font-medium text-muted-foreground w-28">Amount</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => {
                const invItem = item.inventoryItemId ? inventory.find((inv) => inv.id === item.inventoryItemId) : null;
                const totalCols = hasInventory ? 8 : 6;
                return (
                  <React.Fragment key={i}>
                  <tr className="border-b last:border-0">
                    {hasInventory && (
                      <td className="px-3 py-2">
                        <ProductPickerWithBundle
                          inventory={inventory}
                          selectedItemId={item.inventoryItemId}
                          onSelect={(id) => selectInventoryItem(i, id)}
                          onBundleSelect={(lines) => insertAdhocBundle(i, lines)}
                          bundleLabel={item.bundleTitle}
                          bundleValue={getAdhocBundleValue(item)}
                          onBundleUpdate={(result) => updateAdhocBundle(i, result)}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <Textarea value={item.description} onChange={(e) => updateItem(i, "description", e.target.value)} placeholder="Item description" className="min-h-8 py-1 text-sm resize-y" rows={1} required />
                    </td>
                    <td className="px-3 py-2">
                      <Input type="number" min={0} step="any" value={item.qty} onChange={(e) => updateItem(i, "qty", Number(e.target.value))} className="h-8 text-right" required />
                    </td>
                    {hasInventory && (
                      <td className="px-3 py-2 text-center">
                        {invItem ? (
                          <Badge variant={invItem.qty < item.qty ? "destructive" : "secondary"} className="text-xs">{invItem.qty}</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <Input type="number" min={0} step={0.01} value={item.rate} onChange={(e) => updateItem(i, "rate", Number(e.target.value))} className="h-8 text-right" required />
                    </td>
                    <td className="px-3 py-2">
                      <Input type="number" min={0} max={100} step={0.1} value={item.discount || 0} onChange={(e) => updateItem(i, "discount", Number(e.target.value))} className="h-8 text-right" />
                    </td>
                    <td className="px-3 py-2 text-right font-medium">{formatCurrency(item.amount)}</td>
                    <td className="px-2 py-2">
                      {items.length > 1 && (
                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeItem(i)}>
                          <Trash2 className="w-3.5 h-3.5 text-destructive" />
                        </Button>
                      )}
                    </td>
                  </tr>
                  {hasInventory && <BundleItemsRow item={item} inventory={inventory} colSpan={totalCols} lineQty={item.qty} editable onBundlePriceChange={(subId, price) => handleBundlePriceChange(i, subId, price)} onBundleQtyChange={(subId, qty) => handleBundleQtyChange(i, subId, qty)} />}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="px-3 py-2 border-t">
            <Button type="button" variant="outline" size="sm" onClick={addItem}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Line
            </Button>
          </div>
        </div>
      </div>

      {/* Totals */}
      <div className="flex justify-end">
        <div className="w-64 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="font-medium">{formatCurrency(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-success">
              <span>Discount</span>
              <span className="font-medium">-{formatCurrency(discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-muted-foreground">Tax ({tax}%)</span>
            <span className="font-medium">{formatCurrency(taxAmount)}</span>
          </div>
          <div className="flex justify-between border-t pt-2 text-base font-bold">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
        </div>
      </div>

      {!editInvoice && (
        <div className="border rounded-lg p-4 bg-muted/30 space-y-3">
          <Label className="font-medium text-sm">Payment (Optional)</Label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs">Advance Amount</Label>
              <Input type="number" min={0} step={0.01} value={advanceAmount || ""} onChange={(e) => setAdvanceAmount(Number(e.target.value))} placeholder="0.00" className="mt-1 h-8" />
            </div>
            <div>
              <Label className="text-xs">Payment Account</Label>
              <Select value={advanceMethod} onValueChange={setAdvanceMethod}>
                <SelectTrigger className="mt-1 h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paymentOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Reference</Label>
              <Input value={advanceRef} onChange={(e) => setAdvanceRef(e.target.value)} placeholder="e.g. TXN-001" className="mt-1 h-8" />
            </div>
          </div>
        </div>
      )}

      {/* Ledger option */}
      <div className="border rounded-lg p-4 bg-muted/30 space-y-3">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox checked={addToLedger} onCheckedChange={(v) => setAddToLedger(v === true)} />
          <span className="font-medium text-sm">Add to Ledger</span>
          <span className="text-xs text-muted-foreground">— this invoice will be posted to the account ledger</span>
        </label>
        {addToLedger && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Ledger Account *</Label>
              <Select value={ledgerAccount} onValueChange={setLedgerAccount}>
                <SelectTrigger className="mt-1 h-8">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {paymentOptions.map((opt) => (
                    <SelectItem key={`ledger-${opt.value}`} value={opt.displayName}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Ledger Amount</Label>
              <Input
                type="number" min={0} step={0.01}
                value={ledgerAmount}
                onChange={(e) => setLedgerAmount(e.target.value)}
                placeholder={String(total.toFixed(2))}
                className="mt-1 h-8"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Leave empty to use the invoice total ({formatCurrency(total)}).</p>
            </div>
          </div>
        )}
      </div>

      {/* Payment Summary when editing */}
      {editInvoice && (() => {
        const { invoiceReceipts, totalPaid, remaining, embeddedPaid } = getInvoicePaymentSummary(editInvoice, receipts);
        if (invoiceReceipts.length === 0 && embeddedPaid === 0) return null;
        return (
          <div className="border rounded-lg p-4 bg-muted/30 space-y-3">
            <Label className="font-medium text-sm">Payment History</Label>
            {invoiceReceipts.length > 0 && (
              <div className="space-y-1">
                {invoiceReceipts.map(r => (
                  <div key={r.id} className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{r.number} — {formatDate(r.date)} ({r.paymentMethod})</span>
                    <span className="font-medium text-success">{formatCurrency(r.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            {embeddedPaid > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Advance Payment</span>
                <span className="font-medium text-success">{formatCurrency(embeddedPaid)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-2 text-sm font-bold">
              <span>Total Paid</span>
              <span className="text-success">{formatCurrency(totalPaid)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold">
              <span>Remaining Balance</span>
              <span className={remaining > 0 ? "text-destructive" : remaining < 0 ? "text-destructive" : "text-success"}>{formatCurrency(remaining)}</span>
            </div>
          </div>
        );
      })()}

      <div>
        <Label>Notes</Label>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Payment terms, thank you note..." className="mt-1" maxLength={500} />
      </div>

      <div className="flex gap-3 justify-end">
        <Button type="button" variant="outline" onClick={handleCancel}>Cancel</Button>
        <Button type="submit">{editInvoice ? `Update ${docWord}` : `Create ${docWord}`}</Button>
      </div>
    </form>
  );
}