export const NEXIA_WRITE_PROMPT = `
WRITE ACCESS IS ON: you can also make changes in the software with these tools: add_customer, update_customer, add_supplier, add_expense, add_washing_record, update_item_price, adjust_stock, delete_record.
RULES FOR CHANGES (never break these):
- Collect the needed details first; ask for anything missing. Never invent a name, amount, quantity or price.
- Calling a change tool does NOT save anything. It returns needs_confirmation. Read the details back to the user and ask for a clear yes. Only after the user's own yes call confirm_action.
- DELETE is sensitive: you must ask TWO separate times and get two separate yes answers; call confirm_action after each. If the user says no or is unsure, call cancel_action.
- Never say something was saved or deleted unless confirm_action returned status "done". If a tool returns an error, say it honestly.
- Invoices, receipts, sales orders, quotations, purchases and proposals cannot be created by you yet: open the page with open_page and guide the user.`;

const S = { type: "STRING" }, N = { type: "NUMBER" };
export const NEXIA_WRITE_DECLARATIONS = [
  { name: "add_customer", description: "Prepare a new customer. Needs confirmation.", parameters: { type: "OBJECT", properties: { name: S, phone: S, company: S, address: { ...S, description: "Address; CNIC may be included here" }, email: S }, required: ["name"] } },
  { name: "update_customer", description: "Prepare a change to an existing customer's phone, address, email or company (not the name). Needs confirmation.", parameters: { type: "OBJECT", properties: { name: { ...S, description: "Existing customer name" }, phone: S, address: S, email: S, company: S }, required: ["name"] } },
  { name: "add_supplier", description: "Prepare a new supplier. Needs confirmation.", parameters: { type: "OBJECT", properties: { name: S, phone: S, company: S, address: S, email: S }, required: ["name"] } },
  { name: "add_expense", description: "Prepare a new expense entry. Needs confirmation.", parameters: { type: "OBJECT", properties: { description: S, amount: { ...N, description: "PKR" }, category: { ...S, description: "e.g. Fuel, Salary, Rent, Office" }, payment_method: { ...S, description: "Cash, Bank or Petty Cash" }, date: { ...S, description: "YYYY-MM-DD, default today" } }, required: ["description", "amount", "category"] } },
  { name: "add_washing_record", description: "Prepare a solar washing service record. Needs confirmation.", parameters: { type: "OBJECT", properties: { customer: S, amount: { ...N, description: "PKR" }, panels: { ...N, description: "Number of panels washed" }, phone: S, address: S, notes: S, date: { ...S, description: "YYYY-MM-DD, default today" } }, required: ["customer", "amount", "panels"] } },
  { name: "update_item_price", description: "Prepare a new sale price and/or cost price for a Main Inventory item. Needs confirmation.", parameters: { type: "OBJECT", properties: { item: { ...S, description: "Item name, model or SKU" }, sale_price: N, cost_price: N }, required: ["item"] } },
  { name: "adjust_stock", description: "Prepare a manual stock increase or decrease for a Main Inventory item. Needs confirmation.", parameters: { type: "OBJECT", properties: { item: S, direction: { ...S, enum: ["increase", "decrease"] }, qty: N, reason: S }, required: ["item", "direction", "qty", "reason"] } },
  { name: "delete_record", description: "Prepare deleting a customer, supplier or expense (it moves to Trash). Needs TWO confirmations.", parameters: { type: "OBJECT", properties: { type: { ...S, enum: ["customer", "supplier", "expense"] }, name: { ...S, description: "Customer/supplier name, or expense description" }, amount: { ...N, description: "Expense amount, to pick the right expense" } }, required: ["type", "name"] } },
  { name: "confirm_action", description: "Run the waiting change. Call ONLY after the user themselves said yes to your question.", parameters: { type: "OBJECT", properties: {} } },
  { name: "cancel_action", description: "Drop the waiting change when the user says no.", parameters: { type: "OBJECT", properties: {} } },
];
export const NEXIA_WRITE_TOOLS = new Set(NEXIA_WRITE_DECLARATIONS.map((d) => d.name));

