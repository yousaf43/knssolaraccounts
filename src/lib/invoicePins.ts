import type { Invoice, ProjectMeta } from "@/data/mockData";
import { supabase } from "@/integrations/supabase/client";

export const isInvoicePinned = (invoice: Invoice) => invoice.projectMeta?.pinned === true;

export function pinnedInvoicesFirst(invoices: Invoice[], onlyPinned = false): Invoice[] {
  return invoices.filter(i => !onlyPinned || isInvoicePinned(i))
    .sort((a, b) => Number(isInvoicePinned(b)) - Number(isInvoicePinned(a)));
}

export function pinMetadata(meta: ProjectMeta | null, pinned: boolean): ProjectMeta {
  return { ...(meta || {}), pinned };
}

// Update metadata only, under the caller's existing invoice RLS.
export async function saveInvoicePin(id: string, pinned: boolean): Promise<ProjectMeta> {
  const { data: row, error: readError } = await supabase.from("invoices")
    .select("project_meta").eq("id", id).single();
  if (readError) throw readError;
  const meta = pinMetadata(row.project_meta as ProjectMeta | null, pinned);
  const { data, error } = await supabase.from("invoices")
    .update({ project_meta: meta }).eq("id", id).select("id").single();
  if (error) throw error;
  if (!data) throw new Error("Invoice pin could not be saved.");
  return meta;
}