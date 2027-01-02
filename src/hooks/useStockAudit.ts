import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { inventoryFromDb } from "@/hooks/useAppData";
import { saveWithRollback } from "@/lib/saveWithRollback";
import { stockAuditEntries } from "@/lib/stockAudit";
import type { InventoryItem, Invoice } from "@/data/mockData";
import { toast } from "sonner";

/** Commit stock + document first. Never report a rolled-back deduction as successful. */
export function useStockAudit() {
  const { user, company } = useAuth();
  return async (invoice: Invoice, inventory: InventoryItem[], oldQty: Map<string, number>, newQty: Map<string, number>, upsertInventory: (item: InventoryItem) => Promise<void>, save: () => Promise<void>, checkLinks = true) => {
    if (!user || !company) throw new Error("Sign in before changing stock.");
    const ids = [...new Set([...oldQty.keys(), ...newQty.keys()])].filter(id => (oldQty.get(id) || 0) !== (newQty.get(id) || 0));
    let observed = inventory;
    if (ids.length) {
      const { data, error } = await supabase.from("inventory").select("*").eq("company_id", company.id).in("id", ids);
      if (error) throw error;
      if (data.length !== ids.length) throw new Error("A stock item is missing. Refresh inventory before retrying.");
      const fresh = data.map(row => inventoryFromDb(row));
      observed = inventory.map(item => fresh.find(row => row.id === item.id) || item);
    }
    const entries = stockAuditEntries(invoice, observed, oldQty, newQty, checkLinks);
    const changes = ids.map(id => {
      const item = observed.find(i => i.id === id)!;
      const qty = item.qty + (oldQty.get(id) || 0) - (newQty.get(id) || 0);
      return { apply: () => upsertInventory({ ...item, qty }), undo: () => upsertInventory(item) };
    });
    await saveWithRollback(changes, save);
    if (!entries.length) return;
    const { error } = await supabase.from("activity_logs").insert(entries.map(entry => ({
      user_id: user.id, company_id: company.id, item_type: "stock_deduct", item_id: invoice.id,
      item_label: invoice.number, action: entry.status === "Negative stock" || entry.before === null ? "stock_alert" : entry.deducted > 0 ? "stock_deduct" : "stock_restore",
      details: JSON.stringify(entry),
    })));
    if (error) toast.error(`Invoice saved, but Stock Deduct Log could not be recorded: ${error.message}. Do not approve again.`);
    else window.dispatchEvent(new CustomEvent("cb-data-changed", { detail: "stock_deduct" }));
    if (entries.some(entry => entry.before === null || entry.remaining! < 0)) toast.warning("Check Stock Deduct Log: unlinked items or negative stock need review.");
  };
}