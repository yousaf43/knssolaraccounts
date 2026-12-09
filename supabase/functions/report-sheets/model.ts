export type Row = Record<string, any>;
const normal = (value: unknown) => String(value ?? '').trim().toLowerCase();
const number = (value: unknown) => Number(value) || 0;
const isSale = (row: Row) => !['pending', 'draft', 'cancelled', 'rejected', 'returned'].includes(normal(row.status));
const unique = (rows: Row[]) => [...new Map(rows.map(row => [row.id, row])).values()];

/** Same per-invoice balance and stock-component revenue rules as reports 037/085. */
export function buildSheetSnapshot(invoices: Row[], receipts: Row[], inventory: Row[]) {
  const sales = unique(invoices).filter(isSale);
  const outstanding = sales.reduce((total, invoice) => {
    const customer = normal(invoice.customer);
    const paid = receipts.filter(receipt => {
      const other = normal(receipt.customer);
      return normal(invoice.number) !== '' && normal(receipt.invoice_number) === normal(invoice.number)
        && (!customer || !other || customer === other || customer.includes(other) || other.includes(customer));
    }).reduce((sum, receipt) => sum + number(receipt.amount), 0)
      + (invoice.payments || []).reduce((sum: number, payment: Row) => sum + number(payment.amount), 0);
    return total + Math.max(0, number(invoice.amount) - paid);
  }, 0);
  const byId = new Map(inventory.map(item => [item.id, item]));
  const byName = new Map(inventory.map(item => [normal(item.name), item]));
  const lines = new Map<string, { date: number; product: string; category: string; revenue: number }>();
  const add = (invoice: Row, product: Row | undefined, amount: number) => {
    if (!product || (product.product_type || 'stock') !== 'stock') return;
    const timestamp = Date.parse(String(invoice.date || ''));
    if (!Number.isFinite(timestamp)) throw new Error(`Invoice ${invoice.number} has an invalid date. Correct it before syncing.`);
    const date = Math.floor(timestamp / 86400000) + 25569;
    const key = JSON.stringify([date, product.id]);
    const line = lines.get(key) || { date, product: String(product.name), category: String(product.category || 'Uncategorized'), revenue: 0 };
    line.revenue += amount;
    lines.set(key, line);
  };
  sales.forEach(invoice => (invoice.items || []).forEach((item: Row) => {
    const product = byId.get(item.inventoryItemId) || byName.get(normal(item.description));
    if (product?.product_type === 'old-balance') return;
    const catalog = product?.product_type === 'bundle' ? (product.bundle_items || []).map((component: Row) => {
      const override = item.bundleItemPrices?.find((saved: Row) => saved.itemId === component.itemId);
      return { itemId: component.itemId, qty: override?.qty ?? component.qty ?? 1, rate: override?.price ?? component.price };
    }) : [];
    const saved = item.adhocLines?.length ? item.adhocLines
      : (item.bundleItemPrices || []).map((component: Row) => ({ itemId: component.itemId, qty: component.qty ?? 1, rate: component.price }));
    const components = saved.length ? saved : catalog;
    if (components.length) {
      components.forEach((component: Row) => {
        const child = byId.get(component.itemId);
        if (child) add(invoice, child, number(component.qty) * number(item.qty) * number(component.rate ?? child.sale_price ?? 0));
      });
    } else add(invoice, product, number(item.amount));
  }));
  const products = [...lines.values()].sort((a, b) => a.date - b.date || a.product.localeCompare(b.product));
  return { outstanding, revenue: products.reduce((sum, row) => sum + row.revenue, 0), products };
}

/** Stock tab: one row per Main Inventory stock product (same merge key as Report 148), with on-hand quantity and inventory cost price. Store Inventory never reaches the sheet. */
export function buildStockRows(inventory: Row[]) {
  const rows = new Map<string, { name: string; qty: number; cost: number }>();
  for (const item of unique(inventory)) {
    if ((item.product_type || 'stock') !== 'stock' || normal(item.location || 'main') !== 'main' || !String(item.name ?? '').trim()) continue;
    const key = normal(item.unique_code) || `${normal(item.sku || item.name)}|${normal(item.model)}`;
    const row = rows.get(key) || { name: String(item.name).trim(), qty: 0, cost: 0 };
    row.qty += number(item.qty);
    if (!row.cost) row.cost = number(item.cost_price);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The user's own tab is found by its permanent id, so renaming it never breaks sync; rows 1-3 (their headings) are never written. */
export const STOCK_TAB = { id: 986647078, title: 'Stock', firstRow: 3 };
export const TABS = { unpaid: '037 - Unpaid Total', sales: '085 - Product Revenue', data: '_KNS Product Sales' };
export const SHEET_ID = '1KANVbJUAcJjPBM4n7PNbw-PPR07ZLx3SpTjPM0N5fcA';

/** Literal SEARCH (rather than regex) plus independent date/category/product selectors. */
export function revenueFormula(rowCount: number) {
  const end = Math.max(2, rowCount + 1);
  const tab = `'${TABS.data}'`;
  return `=IFERROR(SUMPRODUCT(${tab}!D2:D${end},--ISNUMBER(SEARCH(B3,${tab}!B2:B${end})),--IF(OR(B4="",B4="All"),ROW(${tab}!C2:C${end})>0,${tab}!C2:C${end}=B4),--IF(OR(B5="",B5="All"),ROW(${tab}!B2:B${end})>0,${tab}!B2:B${end}=B5),--IF(B6="",ROW(${tab}!A2:A${end})>0,${tab}!A2:A${end}>=B6),--IF(B7="",ROW(${tab}!A2:A${end})>0,${tab}!A2:A${end}<=B7)),0)`;
}