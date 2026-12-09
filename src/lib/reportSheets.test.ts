import { describe, it, expect } from 'vitest';
import { buildSheetSnapshot, buildStockRows } from '../../supabase/functions/report-sheets/model';
import { getInvoicePaymentSummary } from '../utils/invoicePayments';

describe('Google Sheet report totals', () => {
  it('037 sends only outstanding balance, including saved payments and customer-compatible receipts', () => {
    const invoice = { id: '1', number: 'INV-1', customer: 'Ali', date: '2026-11-01', status: 'approved', amount: 1000, payments: [{ amount: 100, date: '2026-11-01', method: 'cash' }], items: [] };
    const receipts = [{ invoice_number: 'INV-1', customer: 'Ali', amount: 200 }, { invoice_number: 'INV-1', customer: 'Ahmed', amount: 500 }];
    const result = buildSheetSnapshot([invoice, invoice, { ...invoice, id: '2', status: 'pending' }, { ...invoice, id: '3', number: 'INV-3', payments: [{ amount: 2000 }] }], receipts, []);
    expect(result.outstanding).toBe(700);
    expect(result.outstanding).toBe(getInvoicePaymentSummary(invoice, receipts.map((r, i) => ({ ...r, id: String(i), number: '', date: '', paymentMethod: '', invoiceNumber: r.invoice_number }))).remaining);
    expect(result).not.toHaveProperty('customers');
  });
  it('085 totals stock only and expands saved bundle components, never whole mixed invoices', () => {
    const stock = { id: 'panel', name: 'ITEL 580W', category: 'Solar Panels', product_type: 'stock', sale_price: 100 };
    const bundle = { id: 'bundle', name: 'System', product_type: 'bundle', bundle_items: [{ itemId: 'panel', qty: 2, price: 100 }] };
    const invoice = { id: '1', number: 'INV-1', date: '2026-11-01', status: 'approved', amount: 2000, items: [{ inventoryItemId: 'bundle', qty: 2, amount: 2000, bundleItemPrices: [{ itemId: 'panel', qty: 3, price: 90 }] }, { inventoryItemId: 'service', qty: 1, amount: 500 }] };
    const result = buildSheetSnapshot([invoice, { ...invoice, id: '2', status: 'returned' }], [], [stock, bundle, { id: 'service', product_type: 'non-stock' }]);
    expect(result.revenue).toBe(540);
    expect(result.products).toEqual([{ date: 46327, product: 'ITEL 580W', category: 'Solar Panels', revenue: 540 }]);
  });
  it('085 keeps individual dates/products available for independent sheet filtering', () => {
    const invoices = [{ id: '1', date: '2026-11-01', status: 'approved', items: [{ inventoryItemId: 'p', amount: 100 }] }, { id: '2', date: '2026-11-02', status: 'paid', items: [{ inventoryItemId: 'p', amount: 200 }] }];
    const snapshot = buildSheetSnapshot(invoices, [], [{ id: 'p', name: 'Panel', product_type: 'stock' }]);
    expect(snapshot.products.filter(p => p.date === 46328).reduce((s, p) => s + p.revenue, 0)).toBe(200);
    expect(snapshot.revenue).toBe(300);
  });
  it('stock tab lists Main Inventory stock products only (never Store Inventory) with on-hand quantity and inventory cost price, merging the same product', () => {
    const rows = buildStockRows([
      { id: 'a', name: 'ITEL 580W', sku: 'P1', qty: 10, cost_price: 20000, product_type: 'stock' },
      { id: 'b', name: 'ITEL 580W', sku: 'P1', qty: 5, cost_price: 20000 },
      { id: 'c', name: 'Installation', qty: 0, cost_price: 0, product_type: 'non-stock' },
      { id: 'd', name: 'Battery', qty: 0, cost_price: 150000, product_type: 'stock' },
      { id: 'e', name: 'ITEL 580W', sku: 'P9', qty: 18, cost_price: 30000, product_type: 'stock', location: 'store' },
      { id: 'f', name: 'Store only', qty: 4, cost_price: 10, location: 'store' },
    ]);
    expect(rows).toEqual([{ name: 'Battery', qty: 0, cost: 150000 }, { name: 'ITEL 580W', qty: 15, cost: 20000 }]);
  });
});
