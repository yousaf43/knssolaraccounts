import { useState, useMemo } from "react";
import { usePagination } from "@/hooks/usePagination";
import { TablePagination } from "@/components/TablePagination";
import { type Expense } from "@/data/mockData";
import { useExpensesCloud, useAccountsCloud, useInvoicesCloud, useLedgerEntriesCloud } from "@/hooks/useAppData";
import { buildDiscountExpenses } from "@/lib/salesDiscounts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Edit, X, Wallet, TrendingDown, PiggyBank, Percent } from "lucide-react";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useSettings } from "@/contexts/SettingsContext";
import { useActivityLog } from "@/hooks/useActivityLog";
import { useTrash } from "@/hooks/useTrash";
import type { Account } from "@/data/defaultAccounts";


const categories = ["Software", "Office", "Marketing", "Utilities", "Travel", "Payroll", "Insurance", "Rent", "Fuel and Transportation", "Bills and Bilties", "Material Delivery and Travel", "Maintenance and other Replacement", "Miscellaneous", "Material Purchase", "Other"];
const paymentMethods = ["Credit Card", "Bank Transfer", "Auto-debit", "Cash", "Check"];
// Nominal accounts mirror the expense categories
const nominalAccounts = categories;


const categoryColors: Record<string, string> = {
  Software: "bg-primary/10 text-primary",
  Office: "bg-accent/10 text-accent",
  Marketing: "bg-warning/10 text-warning",
  Utilities: "bg-muted text-muted-foreground",
  Travel: "bg-success/10 text-success",
  Payroll: "bg-destructive/10 text-destructive",
  Insurance: "bg-secondary text-secondary-foreground",
  "Sales Discount": "bg-warning/10 text-warning",
};

const emptyExpense = (): Partial<Expense> => ({ date: new Date().toISOString().split("T")[0], category: "Other", description: "", amount: 0, paymentMethod: "Cash", nominalAccount: "", projectName: "" });

export default function Expenses() {
  const { formatCurrency, formatDate } = useSettings();
  const { log } = useActivityLog();
  const { moveToTrash } = useTrash();
  const { data: expenses, upsert: upsertExpense, remove: removeExpense } = useExpensesCloud();
  const { data: cloudAccounts } = useAccountsCloud();
  const { data: invoices } = useInvoicesCloud();
  const { data: ledgerEntries } = useLedgerEntriesCloud();
  const accounts = cloudAccounts;
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState<Partial<Expense>>(emptyExpense());
  const [projectFilter, setProjectFilter] = useState("all");
  // Sales Discount rows are optional — toggled by the user
  const [showDiscounts, setShowDiscounts] = useState(false);
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterName, setFilterName] = useState("");
  const discountRows = useMemo(() => (showDiscounts ? buildDiscountExpenses(invoices) : []), [invoices, showDiscounts]);

  const totalDiscounts = discountRows.reduce((s, r) => s + r.amount, 0);
  const expenseTotal = expenses.reduce((sum, e) => sum + e.amount, 0);
  const total = expenseTotal + totalDiscounts;
  const projectSuggestions = useMemo(() => {
    const set = new Set<string>();
    invoices.forEach(i => i.projectName && set.add(i.projectName));
    expenses.forEach(e => e.projectName && set.add(e.projectName));
    return Array.from(set).sort();
  }, [invoices, expenses]);
  const allCategories = useMemo(() => {
    const set = new Set<string>(categories);
    expenses.forEach(e => e.category && set.add(e.category));
    if (showDiscounts) set.add("Sales Discount");
    return Array.from(set).sort();
  }, [expenses, showDiscounts]);
  const rows = useMemo(() => {
    const list: (Expense & { isDiscount?: boolean })[] = [...expenses, ...discountRows];
    const nameQ = filterName.trim().toLowerCase();
    const filtered = list.filter(e => {
      if (projectFilter === "none" && e.projectName) return false;
      if (projectFilter !== "all" && projectFilter !== "none" && (e.projectName || "") !== projectFilter) return false;
      if (filterFrom && (e.date || "") < filterFrom) return false;
      if (filterTo && (e.date || "") > filterTo) return false;
      if (filterCategory !== "all" && e.category !== filterCategory) return false;
      if (nameQ && !(e.description || "").toLowerCase().includes(nameQ)) return false;
      return true;
    });
    return filtered.sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1));
  }, [expenses, discountRows, projectFilter, filterFrom, filterTo, filterCategory, filterName]);
  const pgExpenses = usePagination(rows);
  const hasFilters = filterFrom || filterTo || filterCategory !== "all" || filterName.trim() || projectFilter !== "all";
  const clearFilters = () => { setFilterFrom(""); setFilterTo(""); setFilterCategory("all"); setFilterName(""); setProjectFilter("all"); };


  // Petty Cash account balance
  const pettyCashAccount = accounts.find(a => a.name === "Petty Cash");
  const pettyCashOpeningBalance = pettyCashAccount?.balance ?? 0;
  // Petty Cash ledger balance (transfers in/out) — from cloud ledger
  const pettyCashLedgerBalance = ledgerEntries.filter(e => e.bank === "Petty Cash").reduce((s, e) => s + (e.type === "incoming" ? e.amount : -e.amount), 0);
  const pettyCashBudget = pettyCashOpeningBalance + pettyCashLedgerBalance;
  const cashExpenses = expenses.filter(e => e.paymentMethod === "Cash").reduce((s, e) => s + e.amount, 0);
  const remainingPettyCash = pettyCashBudget - cashExpenses;

  const openAdd = () => { setEditing(null); setForm(emptyExpense()); setShowForm(true); };
  const openEdit = (e: Expense) => { setEditing(e); setForm(e); setShowForm(true); };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description?.trim() || !form.amount || !form.date) return;
    if (editing) {
      await upsertExpense({ ...editing, ...form } as Expense);
      await log("edit", "expense", editing.id, editing.description, `Amount: ${form.amount}`);
      toast.success("Expense updated");
    } else {
      const id = crypto.randomUUID();
      await upsertExpense({ ...form, id } as Expense);
      await log("create", "expense", id, form.description || "", `Amount: ${form.amount}`);
      toast.success("Expense added");
    }
    setShowForm(false);
  };

  const handleDelete = async (id: string) => {
    const exp = expenses.find(e => e.id === id);
    if (exp) {
      await moveToTrash("expense", id, exp);
      await log("delete", "expense", id, exp.description, `Amount: ${exp.amount}`);
    }
    removeExpense(id);
    toast.success("Expense deleted");
  };

  // Category-wise breakdown
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    expenses.forEach(e => { map[e.category] = (map[e.category] || 0) + e.amount; });
    if (totalDiscounts > 0) map["Sales Discount"] = (map["Sales Discount"] || 0) + totalDiscounts;
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [expenses, totalDiscounts]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Expenses</h1>
          <p className="text-muted-foreground text-sm">Track and manage business expenses</p>
        </div>
        <Button onClick={openAdd}>
          <Plus className="w-4 h-4 mr-2" /> Add Expense
        </Button>
      </div>

      {/* Petty Cash & Budget Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-card rounded-lg border p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-full bg-primary/10">
            <PiggyBank className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Petty Cash Budget</p>
            <p className="text-xl font-bold">{formatCurrency(pettyCashBudget)}</p>
          </div>
        </div>
        <div className="bg-card rounded-lg border p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-full bg-destructive/10">
            <TrendingDown className="w-5 h-5 text-destructive" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Cash Expenses</p>
            <p className="text-xl font-bold">{formatCurrency(cashExpenses)}</p>
          </div>
        </div>
        <div className="bg-card rounded-lg border p-4 flex items-center gap-3">
          <div className={`p-2.5 rounded-full ${remainingPettyCash >= 0 ? 'bg-green-500/10' : 'bg-destructive/10'}`}>
            <Wallet className={`w-5 h-5 ${remainingPettyCash >= 0 ? 'text-green-600' : 'text-destructive'}`} />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Remaining Petty Cash</p>
            <p className={`text-xl font-bold ${remainingPettyCash < 0 ? 'text-destructive' : ''}`}>{formatCurrency(remainingPettyCash)}</p>
          </div>
        </div>
        <div className="bg-card rounded-lg border p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-full bg-accent/10">
            <TrendingDown className="w-5 h-5 text-accent" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total All Expenses</p>
            <p className="text-xl font-bold">{formatCurrency(total)}</p>
          </div>
        </div>
      </div>

      {/* Customer discounts */}
      <div className="bg-card rounded-lg border p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-full bg-warning/10">
            <Percent className="w-5 h-5 text-warning" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Customer Discounts (Sales Discount)</p>
            <p className="text-xl font-bold">{formatCurrency(totalDiscounts)}</p>
          </div>
        </div>
        <Button
          variant={showDiscounts ? "default" : "outline"}
          size="sm"
          onClick={() => setShowDiscounts(v => !v)}
        >
          {showDiscounts ? "Hide" : "Show"} in Expenses
        </Button>
      </div>


      {/* Category Breakdown */}
      {categoryBreakdown.length > 0 && (
        <div className="bg-card rounded-lg border p-4">
          <h3 className="text-sm font-semibold mb-3 text-muted-foreground">Category Breakdown</h3>
          <div className="flex flex-wrap gap-3">
            {categoryBreakdown.map(([cat, amt]) => (
              <div key={cat} className="flex items-center gap-2">
                <Badge className={`${categoryColors[cat] || "bg-muted text-muted-foreground"} border-0`}>{cat}</Badge>
                <span className="text-sm font-semibold">{formatCurrency(amt)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {showForm && (
        <div className="bg-card rounded-lg border p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">{editing ? "Edit Expense" : "Add Expense"}</h2>
            <Button variant="ghost" size="icon" onClick={() => setShowForm(false)}><X className="w-4 h-4" /></Button>
          </div>
          <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div><Label>Date *</Label><DateInput value={form.date} onChange={(v) => setForm({ ...form, date: v })} className="mt-1" required /></div>
            <div>
              <Label>Category</Label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select value={form.paymentMethod} onValueChange={(v) => setForm({ ...form, paymentMethod: v })}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{paymentMethods.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2"><Label>Description *</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1" maxLength={200} required /></div>
            <div><Label>Amount *</Label><Input type="number" min={0} step={0.01} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="mt-1" required /></div>
            <div className="md:col-span-3">
              <Label htmlFor="expense-cash-given-to">Cash Given To</Label>
              <Input id="expense-cash-given-to" value={form.cashGivenTo || ""} onChange={(e) => setForm({ ...form, cashGivenTo: e.target.value })} className="mt-1" maxLength={120} placeholder="Person receiving the cash (optional)" />
            </div>
            <div className="md:col-span-3">
              <Label>Nominal Account</Label>
              <Select value={form.nominalAccount || ""} onValueChange={(v) => setForm({ ...form, nominalAccount: v })}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select nominal account (optional)" /></SelectTrigger>
                <SelectContent>{nominalAccounts.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="md:col-span-3">
              <Label>Project / Site</Label>
              <Input
                list="expense-project-suggestions"
                value={form.projectName || ""}
                onChange={(e) => setForm({ ...form, projectName: e.target.value })}
                className="mt-1"
                placeholder="Optional — link this expense to a project / site (e.g. labor pay for Site A)"
                maxLength={120}
              />
              <datalist id="expense-project-suggestions">
                {projectSuggestions.map((p) => <option key={p} value={p} />)}
              </datalist>
            </div>
            <div className="md:col-span-3 flex gap-3 justify-end">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button type="submit">{editing ? "Update" : "Add"}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="bg-card rounded-lg border p-3 flex flex-wrap items-end gap-3">
        <div>
          <Label className="text-xs text-muted-foreground">From Date</Label>
          <DateInput value={filterFrom} onChange={(v) => setFilterFrom(v)} className="h-8 text-xs w-36 mt-1" />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">To Date</Label>
          <DateInput value={filterTo} onChange={(v) => setFilterTo(v)} className="h-8 text-xs w-36 mt-1" />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Category</Label>
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="h-8 text-xs w-44 mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {allCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Project / Site</Label>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger className="h-8 text-xs w-44 mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Projects</SelectItem>
              <SelectItem value="none">No Project (Overhead)</SelectItem>
              {projectSuggestions.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 min-w-[180px]">
          <Label className="text-xs text-muted-foreground">Search by Name</Label>
          <Input value={filterName} onChange={(e) => setFilterName(e.target.value)} placeholder="Search description..." className="h-8 text-xs mt-1" />
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters} className="h-8 text-xs">
            <X className="w-3 h-3 mr-1" /> Clear
          </Button>
        )}
      </div>

      <div className="bg-card rounded-lg border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Category</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Description</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Cash Given To</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Project / Site</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Nominal Account</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground">Payment</th>
              <th className="text-right px-4 py-3 font-medium text-muted-foreground">Amount</th>
              <th className="text-center px-4 py-3 font-medium text-muted-foreground">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pgExpenses.paginatedItems.map((e) => (
              <tr key={e.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                <td className="px-4 py-3 text-muted-foreground">{formatDate(e.date)}</td>
                <td className="px-4 py-3"><Badge className={`${categoryColors[e.category] || "bg-muted text-muted-foreground"} border-0`}>{e.category}</Badge></td>
                <td className="px-4 py-3">{e.description}</td>
                <td className="px-4 py-3">{e.cashGivenTo || "—"}</td>
                <td className="px-4 py-3">{e.projectName ? <Badge variant="outline" className="text-xs">{e.projectName}</Badge> : <span className="text-muted-foreground text-xs">—</span>}</td>
                <td className="px-4 py-3 text-muted-foreground text-xs">{e.nominalAccount || "—"}</td>
                <td className="px-4 py-3 text-muted-foreground">{e.paymentMethod}</td>
                <td className="px-4 py-3 text-right font-semibold">{formatCurrency(e.amount)}</td>
                <td className="px-4 py-3 text-center">
                  {e.isDiscount ? (
                    <span className="text-xs text-muted-foreground">Auto (Invoice)</span>
                  ) : (
                    <div className="flex items-center justify-center gap-1">
                      <button className="p-1.5 rounded hover:bg-muted" onClick={() => openEdit(e)}><Edit className="w-4 h-4 text-muted-foreground" /></button>
                      <ConfirmDeleteDialog onConfirm={() => handleDelete(e.id)} title="Delete Expense?" description={`Are you sure you want to delete this expense of ${formatCurrency(e.amount)}?`} />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TablePagination currentPage={pgExpenses.currentPage} totalPages={pgExpenses.totalPages} totalItems={pgExpenses.totalItems} onPageChange={pgExpenses.goToPage} itemLabel="expense" />
      </div>
    </div>
  );
}
