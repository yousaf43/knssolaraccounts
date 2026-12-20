import { useEffect, useMemo, useState } from "react";
import { FileBadge, Plus, Printer, Pencil, Trash2, Search, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { TablePagination } from "@/components/TablePagination";
import { usePagination } from "@/hooks/usePagination";
import { toast } from "sonner";
import { printProposal } from "@/lib/proposalPrint";
import { proposalPdf } from "@/lib/proposalPdf";
import { deliveryRequest } from "@/lib/proposalDelivery";
import { deliveryReady } from "../../supabase/functions/_shared/proposal-delivery-policy";
import { copyProposal, nextProposalNumber, proposalDiscount } from "@/lib/proposalOptions";
import { productIdentityKey, type ProductResearch } from "@/lib/productSpecs";
import { ProposalProductDetails } from "@/components/ProposalProductDetails";
import { ProposalItemDatasheets } from "@/components/ProposalItemDatasheets";
import { ProposalAssistant } from "@/components/ProposalAssistant";
import { useSalesOrdersCloud, useCustomersCloud, useInventoryCloud } from "@/hooks/useAppData";
import { loadDatasheets, planDatasheets, datasheetUrl, type DatasheetFile } from "@/lib/productDatasheets";
import { attachmentPages } from "@/lib/attachmentPages";
import { matchInventoryRate } from "@/lib/proposalRates";
import { createCustomerSearch, tokenize } from "@/lib/search";
import { useElectricityTariff } from "@/hooks/useElectricityTariff";
import { CATEGORY_LABEL, DEFAULT_DAYTIME_SHARE, INDUSTRIAL_CLASS_LABEL, type IndustrialClass, type TariffChoice } from "@/lib/electricityTariff";
import { inverterRows, inverterSummary, inverterTotalKw, legacyInverterFields, proposalInverters, type ProposalInverter } from "@/lib/proposalInverters";
import { proposalSavings } from "@/lib/proposalSavings";
import { proposalPaymentMethod } from "@/lib/proposalPayment";

export interface ProposalItem {
  inventoryId?: string;
  estimated?: boolean;
  priceSource?: 'inventory' | 'manual' | 'missing';
  model?: string;
  research?: ProductResearch;
  /** Datasheets uploaded or found online directly in this proposal (works without an Inventory product). */
  datasheets?: import('@/lib/productDatasheets').AttachedDatasheet[];
  brand: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

export interface ProposalBattery {
  type: string;
  brand: string;
  model: string;
  units: number;
  kwhEach: number;
  warranty: string;
}

export interface Proposal {
  id: string;
  proposalNo: string;
  date: string;
  validDays: number;
  customerName: string;
  companyName: string;
  address: string;
  city: string;
  phone: string;
  whatsappConsent?: boolean;
  cnic: string;
  systemType: "on-grid" | "off-grid" | "hybrid";
  systemKw: number;
  panelQty: number;
  panelWatt: number;
  panelBrand: string;
  panelWarranty: string;
  inverterKw: number;
  inverterBrand: string;
  inverterWarranty: string;
  /** When false the system is panels-only (e.g. customer already has an inverter) */
  includeInverter: boolean;
  /** Inverter lines; the single inverter fields above mirror their total for older layouts. */
  inverters?: ProposalInverter[];
  structureQty: number;
  structureType: string;
  netBilling: boolean;
  earthing: boolean;
  disco: string;
  /** Electricity connection type used for payback; "auto" = detected from customer details */
  tariffCategory?: TariffChoice;
  /** Percent of units used while the sun is up; blank = typical for the connection type */
  daytimeShare?: number | null;
  /** PKR per exported unit under net billing; blank = current NEPRA rate */
  exportRate?: number | null;
  sanctionedKw?: number;
  mdiKw?: number;
  industrialClass?: IndustrialClass | "auto";
  /** All solar units are used on site in day time; nothing is exported */
  fullSelfUse?: boolean;
  /** PKR saved per solar unit under full self-use; blank = off-peak / normal energy rate */
  selfUseRate?: number | null;
  battery: ProposalBattery | null;
  billSummary?: import('../../supabase/functions/_shared/proposal-planning').BillSummary;
  monthlyUnits: number[];
  items: ProposalItem[];
  hideItemPrices?: boolean;
  /** Undefined means on: attach saved product datasheets after the quotation. */
  attachDatasheets?: boolean;
  /** PKR taken off the items total; `total` is the amount after this discount */
  discount?: number;
  /** Completion time promised to the customer; empty keeps the standard indicative schedule */
  timelineCount?: number;
  timelineUnit?: "days" | "weeks";
  /** Operations and maintenance is offered separately and left out of the cost model */
  omOptional?: boolean;
  total: number;
  paymentMethod: string;
  delivery: string;
  terms: string;
  salesExec: string;
  signedName: string;
  signedTitle: string;
  signedPhone: string;
  signedEmail: string;
  status: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const emptyProposal = (): Omit<Proposal, "id" | "proposalNo"> => ({
  date: new Date().toISOString().slice(0, 10),
  validDays: 3,
  customerName: "",
  companyName: "",
  address: "",
  city: "",
  phone: "",
  cnic: "",
  systemType: "on-grid",
  systemKw: 0,
  panelQty: 0,
  panelWatt: 625,
  panelBrand: "JA Solar",
  panelWarranty: "30 years performance",
  inverterKw: 0,
  inverterBrand: "",
  inverterWarranty: "3 years replacement",
  includeInverter: true,
  inverters: [{ brand: "", model: "", kw: 0, qty: 1, warranty: "3 years replacement" }],
  structureQty: 0,
  structureType: "L2 C-type",
  netBilling: false,
  earthing: false,
  disco: "",
  tariffCategory: "auto",
  battery: null,
  monthlyUnits: Array(12).fill(0),
  items: [],
  hideItemPrices: false,
  total: 0,
  paymentMethod: "Bank / Cash",
  delivery: "Within 1 week after PO.",
  terms: "",
  salesExec: "",
  signedName: "",
  signedTitle: "",
  signedPhone: "",
  signedEmail: "",
  status: "draft",
});

type Row = {
  id: string;
  proposal_no: string;
  customer_name: string;
  system_type: string;
  system_kw: number;
  total: number;
  status: string;
  data: Record<string, unknown>;
  created_at: string;
};

const rowToProposal = (r: Row): Proposal =>
  ({
    ...emptyProposal(),
    ...(r.data as object),
    id: r.id,
    proposalNo: r.proposal_no,
    status: r.status,
    systemKw: Number(r.system_kw) || 0,
    paymentMethod: proposalPaymentMethod(String(r.data.paymentMethod || "")),
  }) as Proposal;

export default function Proposals() {
  const { user, company } = useAuth();
  const { settings, formatCurrency, formatDate } = useSettings();
  const { data: salesOrdersAll } = useSalesOrdersCloud();
  const { data: inventory } = useInventoryCloud();
  const { data: customers } = useCustomersCloud();
  const [sheetFiles, setSheetFiles] = useState<DatasheetFile[]>([]);
  useEffect(() => { loadDatasheets().then(setSheetFiles).catch(() => setSheetFiles([])); }, []);
  const sheetIds = useMemo(() => new Set(sheetFiles.map((f) => f.inventoryId)), [sheetFiles]);
  const matchCustomerTokens = useMemo(() => createCustomerSearch(customers), [customers]);
  const { tariff, checking, refresh: refreshTariff } = useElectricityTariff();
  const checkRates = async () => {
    const res = await refreshTariff(true);
    if (res.changed) toast.success("Electricity rates updated to the latest tariff");
    else if (res.ok) toast.success("Rates are already up to date");
    else toast.error("Couldn't check new rates right now — using the saved rates");
  };
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Proposal | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Omit<Proposal, "id" | "proposalNo">>(emptyProposal());

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("proposals")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load proposals");
    setRows((data as Row[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const systemKw = useMemo(
    () => +(((form.panelQty || 0) * (form.panelWatt || 0)) / 1000).toFixed(2),
    [form.panelQty, form.panelWatt]
  );
  const preview = useMemo(() => proposalSavings({ ...form, systemKw }, tariff), [form, systemKw, tariff]);
  const detected = { category: preview.category, reason: preview.reason };
  const inverterList = inverterRows(form);
  const inverterKwTotal = inverterTotalKw(proposalInverters(form));
  const itemsTotal = useMemo(
    () => form.items.reduce((a, it) => a + (it.amount || 0), 0),
    [form.items]
  );
  const discount = proposalDiscount(itemsTotal, form.discount);
  const netTotal = itemsTotal - discount;
  const selfUseDefault = useMemo(() => proposalSavings({ ...form, systemKw, fullSelfUse: true, selfUseRate: null }, tariff).sv.avgRate, [form, systemKw, tariff]);

  const filtered = rows.filter((r) => matchCustomerTokens(tokenize(search), r.proposal_no, r.customer_name));
  const { paginatedItems, currentPage, totalPages, totalItems, goToPage, resetPage } = usePagination(filtered, 25);

  const nextNo = () => {
    return nextProposalNumber(rows.map((r) => r.proposal_no), new Date().toISOString().slice(0, 10));
  };

  const duplicate = async (r: Row) => {
    if (!user || duplicating) return;
    setDuplicating(true);
    try {
      const copy = copyProposal(rowToProposal(r), nextNo(), new Date().toISOString().slice(0, 10));
      const { proposalNo, ...data } = copy;
      const { error } = await supabase.from("proposals").insert([{
        user_id: user.id,
        company_id: company?.id ?? null,
        proposal_no: proposalNo,
        customer_name: copy.customerName,
        system_type: copy.systemType,
        system_kw: copy.systemKw,
        total: copy.total,
        status: copy.status,
        data: JSON.parse(JSON.stringify(data)),
      }]);
      if (error) throw error;
      toast.success(`Proposal duplicated as ${proposalNo}`);
      await load();
    } catch {
      toast.error("Failed to duplicate proposal");
    } finally {
      setDuplicating(false);
    }
  };

  const openNew = () => {
    setEditing(null);
    setForm(emptyProposal());
    setOpen(true);
  };

  const openEdit = (r: Row) => {
    const p = rowToProposal(r);
    setEditing(p);
    const { id: _id, proposalNo: _no, ...rest } = p;
    setForm({ ...rest, inverters: inverterRows(rest) });
    setOpen(true);
  };

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const setInverters = (update: (list: ProposalInverter[]) => ProposalInverter[]) =>
    setForm((f) => {
      const inverters = update(inverterRows(f));
      return { ...f, inverters, ...legacyInverterFields(inverters.filter((x) => x.kw > 0 && x.qty > 0)) };
    });
  const setInverter = (i: number, patch: Partial<ProposalInverter>) =>
    setInverters((list) => list.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  /** Assistant patches use the single inverter fields; turn them into one inverter line. */
  const applyAssistant = (patch: Partial<typeof form>) =>
    setForm((current) => {
      const next = { ...current, ...patch };
      if (!patch.inverters && ("inverterKw" in patch || "inverterBrand" in patch || "inverterWarranty" in patch))
        next.inverters = [{ brand: next.inverterBrand || "", model: "", kw: Number(next.inverterKw) || 0, qty: 1, warranty: next.inverterWarranty || "" }];
      return next;
    });

  const withInventoryRate = (it: ProposalItem, overwrite: boolean): ProposalItem => {
    if (!overwrite && it.unitPrice > 0) return it;
    const match = matchInventoryRate(it, inventory);
    if (match) return { ...it, inventoryId: match.id, unitPrice: match.salePrice, priceSource: "inventory", amount: (it.qty || 0) * match.salePrice };
    if (it.priceSource === "inventory") return { ...it, inventoryId: undefined, unitPrice: 0, priceSource: "missing", amount: 0 };
    return it.unitPrice > 0 ? it : { ...it, priceSource: "missing" };
  };

  const setItem = (i: number, patch: Partial<ProposalItem>) =>
    setForm((f) => {
      const items = f.items.map((it, idx) => {
        if (idx !== i) return it;
        let next = { ...it, ...patch };
        if (productIdentityKey(next) !== productIdentityKey(it)) {
          next.research = undefined;
          if (next.priceSource !== "manual") next = withInventoryRate(next, true);
        }
        next.amount = (next.qty || 0) * (next.unitPrice || 0);
        return next;
      });
      return { ...f, items };
    });

  const addItem = () =>
    setForm((f) => ({
      ...f,
      items: [...f.items, { brand: "", description: "", qty: 1, unit: "Nos", unitPrice: 0, amount: 0 }],
    }));

  const fillItemsFromSystem = () =>
    setForm((f) => {
      const items: ProposalItem[] = [];
      if (f.panelQty > 0)
        items.push({
          brand: f.panelBrand,
          description: `Solar panels ${f.panelWatt}W (${f.panelQty} pcs) — ${systemKw} kWp`,
          qty: f.panelQty,
          unit: "Nos",
          unitPrice: 0,
          amount: 0,
        });
      for (const inv of proposalInverters(f))
        items.push({
          brand: inv.brand,
          ...(inv.model ? { model: inv.model } : {}),
          description: `${inv.kw} kW ${f.systemType} inverter${inv.warranty ? ` — ${inv.warranty} warranty` : ""}`,
          qty: inv.qty,
          unit: "Nos",
          unitPrice: 0,
          amount: 0,
        });
      if (f.structureQty > 0)
        items.push({
          brand: f.structureType,
          description: "Mounting structure sets",
          qty: f.structureQty,
          unit: "Set",
          unitPrice: 0,
          amount: 0,
        });
      if (f.battery && f.battery.units > 0)
        items.push({
          brand: f.battery.brand,
          description: `${f.battery.model} ${f.battery.type} battery ${f.battery.kwhEach} kWh`,
          qty: f.battery.units,
          unit: "Nos",
          unitPrice: 0,
          amount: 0,
        });
      if (f.netBilling)
        items.push({ brand: f.disco, description: "Net billing & green meter", qty: 1, unit: "Job", unitPrice: 0, amount: 0 });
      if (f.earthing)
        items.push({ brand: "", description: "Earthing & lightning arrestor", qty: 1, unit: "Job", unitPrice: 0, amount: 0 });
      items.push({ brand: "", description: "Installation & commissioning", qty: 1, unit: "Job", unitPrice: 0, amount: 0 });
      return { ...f, items: items.map((it) => withInventoryRate(it, true)) };
    });

  const [matchingRates, setMatchingRates] = useState(false);
  const refreshRates = async () => {
    const items = form.items.map((it) => withInventoryRate(it, it.priceSource !== "manual"));
    const pending = items
      .map((it, index) => ({ index, brand: it.brand, description: it.description, model: it.model }))
      .filter((l) => items[l.index].priceSource !== "manual" && !(items[l.index].unitPrice > 0) && (l.description || "").trim());
    setForm((f) => ({ ...f, items }));
    let aiFound = 0;
    if (pending.length) {
      setMatchingRates(true);
      try {
        const { data, error } = await supabase.functions.invoke("match-inventory-rates", { body: { lines: pending } });
        if (error || data?.error) throw new Error(data?.error || error?.message);
        const matches: { index: number; id: string; salePrice: number }[] = data?.matches || [];
        aiFound = matches.filter((m) => m.salePrice > 0 && pending.some((p) => p.index === m.index)).length;
        if (matches.length) {
          setForm((f) => ({
            ...f,
            items: f.items.map((it, i) => {
              const m = matches.find((x) => x.index === i);
              if (!m || !(m.salePrice > 0) || it.unitPrice > 0) return it;
              return { ...it, inventoryId: m.id, unitPrice: m.salePrice, priceSource: "inventory", amount: (it.qty || 0) * m.salePrice };
            }),
          }));
        }
      } catch (e) {
        toast.error(`AI matching unavailable: ${(e as Error).message}`);
      } finally {
        setMatchingRates(false);
      }
    }
    setTimeout(() => {
      const found = items.filter((it) => it.priceSource === "inventory").length + aiFound;
      const missing = items.filter((it) => !(it.unitPrice > 0)).length - aiFound;
      toast.message(`${found} rate(s) taken from inventory${missing > 0 ? ` — ${missing} item(s) still need a rate` : ""}`);
    }, 0);
  };

  const save = async () => {
    if (!user || saving) return;
    if (!form.customerName.trim()) {
      toast.error("Customer name is required");
      return;
    }
    setSaving(true);
    try {
    const payload = {
      user_id: user.id,
      company_id: company?.id ?? null,
      customer_name: form.customerName,
      system_type: form.systemType,
      system_kw: systemKw,
      total: netTotal,
      status: form.status,
      data: JSON.parse(JSON.stringify({ ...form, discount, systemKw, total: netTotal })),
      updated_at: new Date().toISOString(),
    };
    if (editing) {
      const { error } = await supabase.from("proposals").update(payload).eq("id", editing.id);
      if (error) return toast.error("Failed to save proposal");
      toast.success("Proposal updated");
    } else {
      const { data: saved, error } = await supabase
        .from("proposals")
        .insert([{ ...payload, proposal_no: nextNo() }]).select('*').single();
      if (error) return toast.error("Failed to save proposal");
      toast.success("Proposal saved");
      if (saved && form.whatsappConsent) {
        const validation = deliveryReady(form);
        if (validation) toast.warning(`Proposal saved; WhatsApp not sent: ${validation}`);
        else {
          try {
            // Server rechecks the switch before dispatch and uniquely claims the proposal.
            const pdf = await proposalPdf(rowToProposal(saved as Row), { name: settings.companyName || 'K&S Solar Energy', address: settings.companyAddress || '', phone: settings.companyPhone || '', email: settings.companyEmail || '', logoUrl: settings.logoUrl || '' }, formatDate, [], tariff);
            const body = new FormData(); body.append('action', 'send'); body.append('proposalId', saved.id); body.append('pdf', pdf, `${saved.proposal_no}.pdf`);
            const result = await deliveryRequest(body);
            if (result.status === 'accepted') toast.success('Proposal PDF accepted by WhatsApp');
            else if (result.status === 'disabled') toast.message('Automatic WhatsApp sending is off');
          } catch (e) { toast.error(`Proposal saved; WhatsApp not sent: ${e instanceof Error ? e.message : 'Delivery failed'}`); }
        }
      }
    }
    setOpen(false);
    void load();
    } finally { setSaving(false); }
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("proposals").delete().eq("id", id);
    if (error) return toast.error("Failed to delete");
    toast.success("Proposal deleted");
    void load();
  };

  const doPrint = (r: Row) => {
    const proposal = rowToProposal(r);
    const datasheets = async () => {
      if (proposal.attachDatasheets === false) return { pages: [], missing: [] };
      const ids = [...new Set(proposal.items.map((i) => i.inventoryId).filter(Boolean) as string[])];
      const plan = planDatasheets(proposal.items, inventory, ids.length ? await loadDatasheets(ids) : []);
      const pages: { title: string; image: string }[] = [];
      for (const product of plan.products) for (const file of product.files) {
        try {
          const images = await attachmentPages(await datasheetUrl(file.filePath), file.filePath);
          images.forEach((image) => pages.push({ title: product.name, image }));
        } catch { plan.missing.push(`${product.name} (file could not be read)`); }
      }
      if (plan.missing.length) toast.warning(`No datasheet for: ${plan.missing.join(", ")}`);
      return { pages, missing: plan.missing };
    };
    printProposal(datasheets, proposal, {
      name: settings.companyName || "K&S Solar Energy",
      address: settings.companyAddress || "",
      phone: settings.companyPhone || "",
      email: settings.companyEmail || "",
      logoUrl: settings.logoUrl || "",
    }, formatDate, salesOrdersAll
      .filter((o) => o.location === "completed" && o.status !== "cancelled")
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .slice(0, 8)
      .map((o) => ({
        title: o.projectName || o.customer,
        customer: o.customer,
        date: o.date,
        detail: (o.items || []).slice(0, 3).map((i) => i.description).filter(Boolean).join(" • "),
      })), tariff);
  };

  // Battery step is always available: on-grid systems can also add backup batteries.
  const hasBattery = true;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileBadge className="w-6 h-6 text-primary" />
            Proposals
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Create customer proposals with system details and generate a professional PDF.
          </p>
        </div>
        <Button onClick={openNew}>
          <Plus className="w-4 h-4 mr-2" /> New Proposal
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search by proposal no or customer..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
      </div>

      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-muted-foreground">Loading proposals...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground">
            <FileBadge className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <p className="font-medium">No proposals yet</p>
            <p className="text-sm mt-1">Click "New Proposal" to create your first customer proposal.</p>
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Proposal #</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>System</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.proposal_no}</TableCell>
                    <TableCell>{r.customer_name}</TableCell>
                    <TableCell>
                      {r.system_kw} kW {r.system_type}
                    </TableCell>
                    <TableCell className="text-right">{formatCurrency(r.total)}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === "sent" ? "default" : "secondary"}>{r.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex gap-1 justify-end">
                        <Button size="sm" variant="ghost" onClick={() => doPrint(r)} title="Print / PDF">
                          <Printer className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(r)} title="Edit">
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void duplicate(r)} disabled={duplicating} title="Duplicate proposal" aria-label={`Duplicate proposal ${r.proposal_no}`}>
                          <Copy className="w-4 h-4" />
                        </Button>
                        <ConfirmDeleteDialog
                          title={`Delete proposal "${r.proposal_no}"?`}
                          description="This proposal will be permanently deleted."
                          onConfirm={() => void remove(r.id)}
                        >
                          <Button size="sm" variant="ghost">
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </ConfirmDeleteDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination currentPage={currentPage} totalPages={totalPages} totalItems={totalItems} onPageChange={goToPage} itemLabel="proposal" />
          </>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-4xl max-h-[90vh] overflow-y-auto [&_div]:min-w-0 [&_input]:min-w-0">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit Proposal ${editing.proposalNo}` : "New Proposal"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-6">
            <ProposalAssistant draft={form} onApply={applyAssistant} />
            {/* System type */}
            <section>
              <h3 className="font-semibold text-sm mb-2">System Type</h3>
              <div className="grid grid-cols-3 gap-2">
                {(["on-grid", "off-grid", "hybrid"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set("systemType", t)}
                    className={`rounded-md border-2 px-3 py-2 text-sm font-medium capitalize transition-colors ${
                      form.systemType === t
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border hover:border-primary/40"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </section>

            {/* Customer */}
            <section>
              <h3 className="font-semibold text-sm mb-2">Customer</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div><Label>Customer name *</Label><Input value={form.customerName} onChange={(e) => set("customerName", e.target.value)} /></div>
                <div><Label>Company / place</Label><Input value={form.companyName} onChange={(e) => set("companyName", e.target.value)} /></div>
                <div><Label>City</Label><Input value={form.city} onChange={(e) => set("city", e.target.value)} /></div>
                <div className="col-span-2"><Label>Address</Label><Input value={form.address} onChange={(e) => set("address", e.target.value)} /></div>
                <div><Label>Contact number</Label><Input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></div>
                <div><Label>CNIC (optional)</Label><Input value={form.cnic} onChange={(e) => set("cnic", e.target.value)} /></div>
                <div><Label>Proposal date</Label><DateInput value={form.date} onChange={(v) => set("date", v)} /></div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Checkbox id="proposal-whatsapp-consent" checked={form.whatsappConsent === true} onCheckedChange={v => set('whatsappConsent', v === true)} />
                <Label htmlFor="proposal-whatsapp-consent">Customer agreed to receive this proposal on WhatsApp</Label>
              </div>
            </section>

            {/* System */}
            <section>
              <h3 className="font-semibold text-sm mb-2">System</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><Label>Number of panels</Label><Input type="number" min={0} value={form.panelQty || ""} onChange={(e) => set("panelQty", +e.target.value)} /></div>
                <div><Label>Panel watt</Label><Input type="number" min={0} value={form.panelWatt || ""} onChange={(e) => set("panelWatt", +e.target.value)} /></div>
                <div className="col-span-2"><Label>Panel brand</Label><Input value={form.panelBrand} onChange={(e) => set("panelBrand", e.target.value)} /></div>
                <div className="col-span-2"><Label>Panel warranty</Label><Input value={form.panelWarranty} onChange={(e) => set("panelWarranty", e.target.value)} /></div>
                <div className="col-span-2 md:col-span-4 flex items-center gap-2 pb-1">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.includeInverter !== false} onChange={(e) => set("includeInverter", e.target.checked)} />
                    Inverter included in this system
                  </label>
                </div>
                {form.includeInverter !== false && (
                  <div className="col-span-2 md:col-span-4 space-y-2 rounded-md border p-3">
                    {inverterList.map((inv, i) => (
                      <div key={i} className="grid grid-cols-2 md:grid-cols-[1fr_1fr_90px_70px_1fr_auto] gap-2 items-end">
                        <div><Label>Inverter brand</Label><Input value={inv.brand} onChange={(e) => setInverter(i, { brand: e.target.value })} placeholder="Huawei" /></div>
                        <div><Label>Model (optional)</Label><Input value={inv.model || ""} onChange={(e) => setInverter(i, { model: e.target.value })} placeholder="SUN2000-150K" /></div>
                        <div><Label>Size (kW each)</Label><Input type="number" step="0.1" min={0} value={inv.kw || ""} onChange={(e) => setInverter(i, { kw: +e.target.value })} /></div>
                        <div><Label>Qty</Label><Input type="number" min={1} value={inv.qty || ""} onChange={(e) => setInverter(i, { qty: Math.max(1, Math.round(+e.target.value) || 1) })} aria-label={`Inverter ${i + 1} quantity`} /></div>
                        <div><Label>Warranty</Label><Input value={inv.warranty} onChange={(e) => setInverter(i, { warranty: e.target.value })} /></div>
                        <Button type="button" variant="ghost" size="sm" disabled={inverterList.length < 2} onClick={() => setInverters((list) => list.filter((_, idx) => idx !== i))} aria-label={`Remove inverter ${i + 1}`}>
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => setInverters((list) => [...list, { brand: list[0]?.brand || "", model: "", kw: 0, qty: 1, warranty: list[0]?.warranty || "3 years replacement" }])}>
                        <Plus className="w-4 h-4 mr-1" /> Add another inverter
                      </Button>
                      <p className="text-sm text-muted-foreground">
                        Total inverter capacity: <b className="text-foreground">{inverterKwTotal} kW</b>
                        {proposalInverters(form).length > 0 && <> ({inverterSummary(proposalInverters(form))})</>}
                      </p>
                    </div>
                  </div>
                )}
                <div><Label>Structure qty</Label><Input type="number" min={0} value={form.structureQty || ""} onChange={(e) => set("structureQty", +e.target.value)} /></div>
                <div><Label>Structure type</Label><Input value={form.structureType} onChange={(e) => set("structureType", e.target.value)} /></div>
                <div className="col-span-2 flex items-end gap-4 pb-1">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.netBilling} onChange={(e) => set("netBilling", e.target.checked)} />
                    Net billing included
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.earthing} onChange={(e) => set("earthing", e.target.checked)} />
                    Earthing & lightning arrestor
                  </label>
                </div>
                {form.netBilling && (
                  <div className="col-span-2"><Label>Distribution company</Label><Input value={form.disco} onChange={(e) => set("disco", e.target.value)} placeholder="FESCO" /></div>
                )}
              </div>
              <p className="text-sm text-muted-foreground mt-2">
                System size: <b className="text-foreground">{systemKw} kWp</b>
              </p>
            </section>

            {/* Battery */}
            {hasBattery && (
              <section>
                <h3 className="font-semibold text-sm mb-2">Battery (optional)</h3>
                {!form.battery ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      set("battery", { type: "Lithium (LiFePO4)", brand: "", model: "", units: 1, kwhEach: 5.12, warranty: "5 years replacement" })
                    }
                  >
                    <Plus className="w-4 h-4 mr-1" /> Add battery
                  </Button>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div>
                      <Label>Type</Label>
                      <Select value={form.battery.type} onValueChange={(v) => set("battery", { ...form.battery!, type: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Lithium (LiFePO4)">Lithium (LiFePO4)</SelectItem>
                          <SelectItem value="Lead-acid tubular">Lead-acid tubular</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div><Label>Brand</Label><Input value={form.battery.brand} onChange={(e) => set("battery", { ...form.battery!, brand: e.target.value })} /></div>
                    <div><Label>Model</Label><Input value={form.battery.model} onChange={(e) => set("battery", { ...form.battery!, model: e.target.value })} /></div>
                    <div><Label>Warranty</Label><Input value={form.battery.warranty} onChange={(e) => set("battery", { ...form.battery!, warranty: e.target.value })} /></div>
                    <div><Label>Units</Label><Input type="number" min={1} value={form.battery.units} onChange={(e) => set("battery", { ...form.battery!, units: +e.target.value })} /></div>
                    <div><Label>kWh per battery</Label><Input type="number" step="0.1" min={0} value={form.battery.kwhEach} onChange={(e) => set("battery", { ...form.battery!, kwhEach: +e.target.value })} /></div>
                    <div className="col-span-2 flex items-end">
                      <Button variant="ghost" size="sm" onClick={() => set("battery", null)}>Remove battery</Button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Monthly usage */}
            <section>
              <h3 className="font-semibold text-sm mb-2">Electricity Usage (units per month)</h3>
              <div className="grid grid-cols-4 md:grid-cols-6 gap-2">
                {MONTHS.map((m, i) => (
                  <div key={m}>
                    <Label className="text-xs">{m}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={form.monthlyUnits[i] || ""}
                      onChange={(e) =>
                        setForm((f) => {
                          const mu = [...f.monthlyUnits];
                          mu[i] = +e.target.value;
                          return { ...f, monthlyUnits: mu };
                        })
                      }
                    />
                  </div>
                ))}
              </div>
              <p className="text-sm text-muted-foreground mt-2">
                Annual usage: <b className="text-foreground">{form.monthlyUnits.reduce((a, b) => a + (b || 0), 0).toLocaleString()} units</b>
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-[220px_1fr] items-end">
                <div>
                  <Label>Electricity connection type</Label>
                  <Select value={form.tariffCategory || "auto"} onValueChange={(v) => set("tariffCategory", v as TariffChoice)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Auto detect</SelectItem>
                      {(Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[]).map((k) => (
                        <SelectItem key={k} value={k}>{CATEGORY_LABEL[k]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-xs text-muted-foreground space-y-1">
                  <p>
                    Payback uses <b className="text-foreground">{CATEGORY_LABEL[detected.category]}</b> rates ({detected.reason})
                    {preview.sv.industrialClass && <>, tariff <b className="text-foreground">{INDUSTRIAL_CLASS_LABEL[preview.sv.industrialClass]}</b>{preview.sv.timeOfUse ? " peak/off-peak" : ""}</>}.
                  </p>
                  <p>
                    Rates: {tariff.source}{tariff.effectiveLabel ? ` — ${tariff.effectiveLabel}` : ""}, last changed {formatDate(tariff.updatedAt)}.{" "}
                    <button type="button" className="text-primary underline disabled:opacity-50" disabled={checking} onClick={checkRates}>
                      {checking ? "Checking…" : "Check for new rates"}
                    </button>
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-start gap-2">
                <Checkbox id="proposal-full-self-use" className="mt-0.5" checked={form.fullSelfUse === true} onCheckedChange={(checked) => set("fullSelfUse", checked === true)} />
                <div>
                  <Label htmlFor="proposal-full-self-use">100% solar self-use (zero export)</Label>
                  <p className="text-[11px] text-muted-foreground">Customer uses every solar unit in day time, so nothing goes to the grid at the low buy-back rate.</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <Label>Day-time use (%)</Label>
                  <Input type="number" min={0} max={100} disabled={form.fullSelfUse === true} value={form.fullSelfUse ? 100 : form.daytimeShare ?? ""} placeholder={String(Math.round(DEFAULT_DAYTIME_SHARE[detected.category] * 100))} onChange={(e) => set("daytimeShare", e.target.value === "" ? null : Math.min(100, Math.max(0, +e.target.value)))} />
                  <p className="text-[11px] text-muted-foreground mt-1">Share of units used while the sun is up</p>
                </div>
                {form.fullSelfUse && (
                  <div>
                    <Label htmlFor="proposal-self-rate">Grid rate saved (PKR/unit)</Label>
                    <Input id="proposal-self-rate" type="number" step="0.01" min={0} value={form.selfUseRate ?? ""} placeholder={String(+selfUseDefault.toFixed(2))} onChange={(e) => set("selfUseRate", e.target.value === "" ? null : Math.max(0, +e.target.value))} />
                    <p className="text-[11px] text-muted-foreground mt-1">Blank = normal (off-peak) rate</p>
                  </div>
                )}
                {form.netBilling && !form.fullSelfUse && (
                  <div>
                    <Label>Export rate (PKR/unit)</Label>
                    <Input type="number" step="0.01" min={0} value={form.exportRate ?? ""} placeholder={String(tariff.rates.exportRate)} onChange={(e) => set("exportRate", e.target.value === "" ? null : Math.max(0, +e.target.value))} />
                    <p className="text-[11px] text-muted-foreground mt-1">Net billing buy-back rate</p>
                  </div>
                )}
                {detected.category === "industrial" && (
                  <>
                    <div>
                      <Label>Industrial tariff</Label>
                      <Select value={form.industrialClass || "auto"} onValueChange={(v) => set("industrialClass", v as IndustrialClass | "auto")}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Auto (by load)</SelectItem>
                          {(Object.keys(INDUSTRIAL_CLASS_LABEL) as IndustrialClass[]).map((k) => (
                            <SelectItem key={k} value={k}>{INDUSTRIAL_CLASS_LABEL[k]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div><Label>Sanctioned load (kW)</Label><Input type="number" min={0} value={form.sanctionedKw || ""} onChange={(e) => set("sanctionedKw", +e.target.value)} /></div>
                    <div><Label>MDI (kW, optional)</Label><Input type="number" min={0} value={form.mdiKw || ""} onChange={(e) => set("mdiKw", +e.target.value)} /></div>
                  </>
                )}
              </div>
              {systemKw > 0 && (
                <div className="mt-3 rounded-md border bg-muted/40 p-3 text-xs grid grid-cols-2 md:grid-cols-4 gap-2" data-testid="savings-preview">
                  <div>Used on site<br /><b className="text-sm text-foreground">{Math.round(preview.yearSelf).toLocaleString()} units/yr</b></div>
                  <div>{form.fullSelfUse ? "Exported (none)" : form.netBilling ? `Exported @ PKR ${preview.sv.exportRate}` : "Not used (no net billing)"}<br /><b className="text-sm text-foreground">{Math.round(form.netBilling || form.fullSelfUse ? preview.yearExport : preview.annualGen - preview.yearSelf).toLocaleString()} units/yr</b></div>
                  <div>Yearly saving<br /><b className="text-sm text-foreground">{formatCurrency(preview.sv.yearSave)}</b></div>
                  <div>Payback<br /><b className="text-sm text-foreground">{preview.sv.yearSave > 0 && netTotal > 0 ? `${(netTotal / preview.sv.yearSave).toFixed(1)} years` : "—"}</b></div>
                  {preview.annualGen > 0 && preview.yearSelf / preview.annualGen < 0.5 && (
                    <p className="col-span-2 md:col-span-4 text-destructive">Most solar units go to the grid at the low buy-back rate. A smaller system or more day-time use would pay back faster.</p>
                  )}
                </div>
              )}
            </section>

            {/* Quotation items */}
            <section>
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <h3 className="font-semibold text-sm">Quotation</h3>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={fillItemsFromSystem}>Fill items from system details</Button>
                  <Button type="button" variant="outline" size="sm" onClick={refreshRates}>Get rates from inventory</Button>
                  <Button type="button" variant="outline" size="sm" onClick={addItem}>+ Add item</Button>
                </div>
              </div>
              <div className="flex items-center gap-2 mb-3">
                <Checkbox id="proposal-lump-sum" checked={form.hideItemPrices === true} onCheckedChange={(checked) => set("hideItemPrices", checked === true)} />
                <Label htmlFor="proposal-lump-sum">Lump-sum quotation (hide product prices in PDF)</Label>
              </div>
              <div className="flex items-center gap-2 mb-3">
                <Checkbox id="proposal-datasheets" checked={form.attachDatasheets !== false} onCheckedChange={(checked) => set("attachDatasheets", checked === true)} />
                <Label htmlFor="proposal-datasheets">Attach product datasheets (Inventory or added here) at the end of the PDF</Label>
              </div>
              {form.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No items yet. Fill system details above, then press "Fill items from system details".</p>
              ) : (
                <div className="border rounded-md overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">#</TableHead>
                        <TableHead className="min-w-[150px]">Item / Brand</TableHead>
                        <TableHead className="min-w-[240px]">Description</TableHead>
                        <TableHead className="min-w-[110px]">Qty</TableHead>
                        <TableHead className="min-w-[100px]">Unit</TableHead>
                        <TableHead className="min-w-[140px]">Unit price</TableHead>
                        <TableHead className="min-w-[120px] text-right">Amount</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {form.items.map((it, i) => (
                        <TableRow key={i}>
                          <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                          <TableCell><Input value={it.brand} onChange={(e) => setItem(i, { brand: e.target.value })} /></TableCell>
                          <TableCell><Input value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} /><ProposalProductDetails item={it} onModelChange={(model) => setItem(i, { model })} onResearch={(key, research) => setForm((f) => ({ ...f, items: f.items.map((entry) => productIdentityKey(entry) === key ? { ...entry, research } : entry) }))} />{it.inventoryId && sheetIds.has(it.inventoryId) && <p className="mt-1 text-[11px] text-primary">Inventory datasheet attached</p>}<ProposalItemDatasheets item={it} onChange={(datasheets) => setItem(i, { datasheets })} /></TableCell>
                          <TableCell><Input className="w-24" aria-label={`Item ${i + 1} quantity`} type="number" min={0} value={it.qty || ""} onChange={(e) => setItem(i, { qty: +e.target.value })} /></TableCell>
                          <TableCell><Input className="w-20" aria-label={`Item ${i + 1} unit`} value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} /></TableCell>
                          <TableCell>
                            <Input type="number" min={0} placeholder="Rate?" value={it.unitPrice || ""} className={!(it.unitPrice > 0) ? "border-destructive bg-destructive/5" : undefined} onChange={(e) => setItem(i, { unitPrice: +e.target.value, priceSource: +e.target.value > 0 ? "manual" : "missing" })} />
                            {it.priceSource === "inventory" && it.unitPrice > 0 && <p className="mt-1 text-[11px] text-primary">From inventory</p>}
                            {!(it.unitPrice > 0) && <p className="mt-1 text-[11px] text-destructive">Please enter rate</p>}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">{formatCurrency(it.amount)}</TableCell>
                          <TableCell>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow>
                        <TableCell colSpan={6} className="text-right font-semibold">Quotation total</TableCell>
                        <TableCell className="text-right font-bold">{formatCurrency(itemsTotal)}</TableCell>
                        <TableCell />
                      </TableRow>
                      <TableRow>
                        <TableCell colSpan={5} className="text-right font-semibold"><Label htmlFor="proposal-discount">Discount (PKR)</Label></TableCell>
                        <TableCell colSpan={2}><Input id="proposal-discount" type="number" min={0} className="text-right" value={form.discount || ""} placeholder="0" onChange={(e) => set("discount", Math.max(0, Math.round(+e.target.value) || 0))} /></TableCell>
                        <TableCell />
                      </TableRow>
                      {discount > 0 && (
                        <TableRow>
                          <TableCell colSpan={6} className="text-right font-semibold">Total after discount</TableCell>
                          <TableCell className="text-right font-bold whitespace-nowrap" data-testid="proposal-net-total">{formatCurrency(netTotal)}</TableCell>
                          <TableCell />
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                <div><Label>Payment method</Label><Input value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)} /></div>
                <div><Label>Delivery</Label><Input value={form.delivery} onChange={(e) => set("delivery", e.target.value)} /></div>
                <div><Label>Sales executive (mobile)</Label><Input value={form.salesExec} onChange={(e) => set("salesExec", e.target.value)} /></div>
                <div><Label>Offer valid for (days)</Label><Input type="number" min={1} value={form.validDays} onChange={(e) => set("validDays", +e.target.value)} /></div>
                <div>
                  <Label htmlFor="proposal-timeline">Project completion time</Label>
                  <div className="flex gap-2">
                    <Input id="proposal-timeline" type="number" min={1} max={form.timelineUnit === "days" ? 30 : 24} placeholder="Standard" value={form.timelineCount || ""} onChange={(e) => set("timelineCount", Math.max(0, Math.round(+e.target.value) || 0))} />
                    <Select value={form.timelineUnit || "weeks"} onValueChange={(v) => set("timelineUnit", v as "days" | "weeks")}>
                      <SelectTrigger className="w-32" aria-label="Completion time unit"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="days">Days</SelectItem>
                        <SelectItem value="weeks">Weeks</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">Printed on the schedule and timeline pages</p>
                </div>
                <div className="flex items-start gap-2 md:pt-6">
                  <Checkbox id="proposal-om-optional" className="mt-0.5" checked={form.omOptional === true} onCheckedChange={(checked) => set("omOptional", checked === true)} />
                  <div>
                    <Label htmlFor="proposal-om-optional">Operations and maintenance is optional</Label>
                    <p className="text-[11px] text-muted-foreground">Shown as an optional service, not included in the total or payback.</p>
                  </div>
                </div>
                <div className="md:col-span-2">
                  <Label>Terms and conditions (one per line; start with ! for red)</Label>
                  <Textarea rows={5} value={form.terms} onChange={(e) => set("terms", e.target.value)} />
                </div>
              </div>
            </section>

            {/* Signed by */}
            <section>
              <h3 className="font-semibold text-sm mb-2">Signed By</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><Label>Name</Label><Input value={form.signedName} onChange={(e) => set("signedName", e.target.value)} /></div>
                <div><Label>Title</Label><Input value={form.signedTitle} onChange={(e) => set("signedTitle", e.target.value)} /></div>
                <div><Label>Mobile</Label><Input value={form.signedPhone} onChange={(e) => set("signedPhone", e.target.value)} /></div>
                <div><Label>Email</Label><Input value={form.signedEmail} onChange={(e) => set("signedEmail", e.target.value)} /></div>
              </div>
            </section>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={saving} onClick={() => void save()}>{saving ? "Saving proposal…" : editing ? "Update Proposal" : "Save Proposal"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
