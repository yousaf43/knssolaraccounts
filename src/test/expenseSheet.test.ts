import { describe, expect, it } from 'vitest';
import { dateBlocks, monthBlocks, entryCells, expenseCategory, expenseEntries, isEmptySlot, newDateRows } from '../../supabase/functions/report-sheets/expenses';
import { writeExpenseSnapshot } from '../../supabase/functions/report-sheets/expenseWriter';

describe('date-wise cash expense Sheet', () => {
  it('uses only cash expenses and Petty Cash ledger entries from December onwards', () => {
    const expense = { id: '1', date: '2026-12-29', category: 'Office', description: 'Supplies', amount: 1000, payment_method: 'Cash', cash_given_to: 'Aoun' };
    const entries = expenseEntries([expense, { ...expense, id: '2', payment_method: 'Bank Transfer' }, { ...expense, id: '3', date: '2026-11-30' }], [
      { id: '4', date: expense.date, bank: 'Petty Cash', type: 'incoming', amount: 5000, description: 'Transfer' },
      { id: '5', date: expense.date, bank: 'Bank', type: 'incoming', amount: 9999 },
    ]);
    expect(entries).toHaveLength(2);
    expect(entryCells(entries[0])).toEqual(['CloudBooks:expense:1', '', '', '', 'Aoun', 1000, '', 'Supplies', 1000]);
    expect(entryCells(entries[1]).slice(2,4)).toEqual(['Transfer', 5000]);
  });
  it('maps the eight categories without treating unsupported categories as known', () => {
    expect(['Fuel and Transportation', 'Office', 'Bills and Bilties', 'Material Delivery and Travel', 'Maintenance and other Replacement', 'Miscellaneous', 'Material Purchase', 'Payroll'].map(expenseCategory)).toEqual([1,2,3,4,5,6,7,8]);
  });
  it('never considers a manual recipient/description/amount a blank slot', () => {
    expect(isEmptySlot(['', '', '', '', 'Naveed', 1000, '', 'Fuel', '=F1-G1'])).toBe(false);
    expect(isEmptySlot(['', '', '', '', '', '', '', '', '=F1-G1'])).toBe(true);
  });
  it('updates owned entries without duplicates, preserves manual lines and clears deleted software lines', async () => {
    const rows: any[][] = [[], [], [], ...newDateRows('2026-12-29', [], 6380)];
    rows[4] = ['', '', '', '', 'ARSHAD', 3000, '', '328 BIKE FUEL', '=F5-G5'];
    const manual = [...rows[4]];
    const gateway = async (path: string, method?: string, body?: any) => {
      if (path.startsWith('?')) return { sheets: [{ properties: { title: 'DEC26', sheetId: 24443575, gridProperties: { rowCount: 1000 } } }] };
      if (path.startsWith('/values')) return { values: structuredClone(rows) };
      for (const request of body.requests) {
        if (request.insertRange) rows.splice(request.insertRange.range.startRowIndex, 0, ...Array.from({ length: request.insertRange.range.endRowIndex - request.insertRange.range.startRowIndex }, () => []));
        if (request.updateCells) {
          const { start, rows: updates } = request.updateCells;
          updates.forEach((r: any, i: number) => {
            rows[start.rowIndex + i] ||= [];
            r.values.forEach((c: any, j: number) => { rows[start.rowIndex + i][start.columnIndex + j] = c.userEnteredValue.numberValue ?? c.userEnteredValue.stringValue ?? c.userEnteredValue.formulaValue; });
          });
        }
      }
      return {};
    };
    const expense = { id: 'test', date: '2026-12-29', category: 'Fuel and Transportation', description: 'More fuel', amount: 1500, payment_method: 'Cash' };
    await writeExpenseSnapshot([expense], [], gateway);
    await writeExpenseSnapshot([{ ...expense, amount: 1600 }], [], gateway);
    expect(rows[4]).toEqual(manual);
    expect(rows.filter(r => r[0] === 'CloudBooks:expense:test')).toHaveLength(1);
    const owned = rows.find(r => r[0] === 'CloudBooks:expense:test');
    expect(owned?.[5]).toBe(1600);
    expect(owned?.[8]).toBe(`=F${rows.indexOf(owned) + 1}-G${rows.indexOf(owned) + 1}`);
    const block = dateBlocks(rows)[0];
    expect(rows[block.total][8]).toContain(`I${block.categories[0].subtotal+1}`);
    expect(rows[block.closing][6]).toBe(`=D${block.total+1}-I${block.total+1}`);
    await writeExpenseSnapshot([], [], gateway);
    expect(rows.filter(r => r[0] === 'CloudBooks:expense:test')).toHaveLength(0);
    expect(rows[4]).toEqual(manual);
  });
  it('adds capacity only within A:I when manual entries fill a category', async () => {
    const rows: any[][] = [[], [], [], ...newDateRows('2026-12-29', [], 6380)];
    rows[4] = ['', '', '', '', 'Manual A', 100, '', 'Fuel A', 100];
    rows[5] = ['', '', '', '', 'Manual B', 200, '', 'Fuel B', 200];
    const requests: any[] = [];
    const gateway = async (path: string, method?: string, body?: any) => {
      if (path.startsWith('?')) return { sheets: [{ properties: { title: 'DEC26', sheetId: 24443575, gridProperties: { rowCount: 1000 } } }] };
      if (path.startsWith('/values')) return { values: structuredClone(rows) };
      requests.push(...body.requests);
      for (const r of body.requests) if (r.insertRange) rows.splice(r.insertRange.range.startRowIndex, 0, []);
      return {};
    };
    await writeExpenseSnapshot([{ id: '1', date: '2026-12-29', category: 'Fuel and Transportation', amount: 500, payment_method: 'Cash' }], [], gateway);
    expect(requests.find(r => r.insertRange)?.insertRange.range).toMatchObject({ startColumnIndex: 0, endColumnIndex: 9, startRowIndex: 6, endRowIndex: 7 });
    expect(rows[4][4]).toBe('Manual A'); expect(rows[5][4]).toBe('Manual B');
  });
  it('reads a mistyped month in a date heading as the tab month, so the entry joins that day', async () => {
    const rows: any[][] = [[], [], [], ...newDateRows('2026-12-03', [], 100)];
    rows[3][1] = '03-11-2026 (TUESDAY)';
    expect(monthBlocks(rows, 'DEC26')[0].date).toBe('2026-12-03');
    const gateway = async (path: string, method?: string, body?: any) => {
      if (path.startsWith('?')) return { sheets: [{ properties: { title: 'DEC26', sheetId: 24443575, gridProperties: { rowCount: 1000 } } }] };
      if (path.startsWith('/values')) return { values: structuredClone(rows) };
      for (const r of body.requests) if (r.updateCells) r.updateCells.rows.forEach((u: any, k: number) => u.values.forEach((c: any, j: number) => { (rows[r.updateCells.start.rowIndex + k] ||= [])[r.updateCells.start.columnIndex + j] = c.userEnteredValue.numberValue ?? c.userEnteredValue.stringValue ?? c.userEnteredValue.formulaValue; }));
      return {};
    };
    const before = rows.length;
    await writeExpenseSnapshot([{ id: '9', date: '2026-12-03', category: 'Office', description: 'Pens', amount: 250, payment_method: 'Cash' }], [], gateway);
    expect(rows).toHaveLength(before);
    expect(rows.filter(r => r[0] === 'CloudBooks:expense:9')).toHaveLength(1);
  });
});
