import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { customerFromDb, inventoryFromDb, invoiceFromDb } from "@/hooks/useAppData";

/** Read to exhaustion, including when the server's response cap is below the requested page size. */
export async function readSalesReportPages(table: "invoices" | "inventory" | "customers", companyId: string) {
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    const { data, error } = await supabase.from(table).select("*").eq("company_id", companyId).order("id").range(rows.length, rows.length + 499);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data as Record<string, unknown>[]);
  }
}
export function useCustomerSalesDetailData(enabled: boolean) {
  const { user, company } = useAuth();
  return useQuery({
    queryKey: ["customer-sales-detail-data", company?.id, user?.id],
    enabled: enabled && !!company?.id && !!user,
    queryFn: async () => {
      const [invoices, customers, inventory] = await Promise.all(["invoices", "customers", "inventory"].map(table => readSalesReportPages(table as "invoices" | "customers" | "inventory", company!.id)));
      return { invoices: invoices.map(invoiceFromDb), customers: customers.map(customerFromDb), inventory: inventory.map(inventoryFromDb) };
    },
  });
}
