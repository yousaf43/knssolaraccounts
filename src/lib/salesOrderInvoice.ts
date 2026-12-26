import type { Invoice, SalesOrder } from "@/data/mockData";

/**
 * Builds the invoice created when a sales order is converted.
 * Stock is taken out during conversion, so the invoice is saved as "approved":
 * a pending copy would offer Approve again and deduct the same stock twice.
 */
export function invoiceFromSalesOrder(so: SalesOrder, number: string, date: string, fallbackNote?: string): Invoice {
  return {
    id: crypto.randomUUID(),
    number,
    projectName: so.projectName,
    customer: so.customer,
    date,
    dueDate: so.deliveryDate,
    amount: so.amount,
    status: "approved",
    items: so.items,
    notes: so.notes ? `From ${so.number}. ${so.notes}` : (fallbackNote || `Converted from ${so.number}`),
    tax: so.tax,
  };
}
