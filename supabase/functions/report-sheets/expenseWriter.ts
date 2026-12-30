import { monthBlocks, entryCells, expenseEntries, EXPENSE_FIRST_DATE, groupEntries, isEmptySlot, isSoftwareRow, monthTitle, newDateRows, type SheetValue } from './expenses.ts';

type Gateway = (path: string, method?: string, body?: unknown) => Promise<any>;
const cell = (value: SheetValue) => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } });
const formula = (value: string) => ({ userEnteredValue: { formulaValue: value } });

export async function writeExpenseSnapshot(expenses: Record<string, any>[], ledger: Record<string, any>[], gateway: Gateway) {
  const entries = expenseEntries(expenses, ledger);
  const metadata = await gateway('?fields=sheets.properties');
  const sheets = metadata.sheets || [];
  // Always revisit DEC26, including when the last software expense is removed.
  const titles = [...new Set(['DEC26', ...entries.map(e => monthTitle(e.date)), ...sheets.map((s: any) => s.properties.title).filter((t: string) => /^[A-Z]{3}\d{2}$/.test(t) && Number(t.slice(3)) >= 27)])];
  let nextId = Math.max(0, ...sheets.map((s: any) => s.properties.sheetId)) + 1;
  let softwareRows = 0;
  let previousClosing: string | undefined;
  titles.sort((a, b) => {
    const order = (t: string) => Number(t.slice(3)) * 12 + ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'].indexOf(t.slice(0, 3));
    return order(a) - order(b);
  });
  for (const title of titles) {
    let sheet = title === 'DEC26' ? sheets.find((s: any) => s.properties.sheetId === 24443575) : sheets.find((s: any) => s.properties.title === title);
    if (!sheet) {
      const id = nextId++;
      await gateway(':batchUpdate', 'POST', { requests: [{ addSheet: { properties: { sheetId: id, title, gridProperties: { rowCount: 1000, columnCount: 9, frozenRowCount: 3 } } } }, { updateCells: { start: { sheetId: id, rowIndex: 1, columnIndex: 0 }, rows: [{ values: ['', 'CASH INFLOW', '', '', 'CASH OUTFLOW'].map(cell) }, { values: ['', 'DATE', 'CASH GIVEN FROM', 'RS.', 'CASH GIVEN TO', 'CASH', 'Retrn.', 'DISCRIPTION', 'EXPENSE'].map(cell) }], fields: 'userEnteredValue' } }] });
      sheet = { properties: { sheetId: id, title, gridProperties: { rowCount: 1000 } } };
    }
    const sheetId = sheet.properties.sheetId;
    const actualTitle = sheet.properties.title;
    const read = async (): Promise<SheetValue[][]> => (await gateway(`/values/'${actualTitle.replaceAll("'", "''")}'!A:I?valueRenderOption=FORMULA`)).values || [];
    let rows = await read();
    let blocks = monthBlocks(rows, title);
    const desired = entries.filter(e => monthTitle(e.date) === title);
    const missing = [...new Set(desired.map(e => e.date))].filter(date => !blocks.some(b => b.date === date)).sort();
    if (missing.length) {
      const appended: SheetValue[][] = [];
      let prior = previousClosing;
      for (const date of missing) {
        const existing = blocks.filter(b => b.date < date && b.closing >= 0).sort((a,b) => a.date.localeCompare(b.date)).pop();
        const opening = existing ? `='${actualTitle}'!G${existing.closing + 1}` : prior || '';
        const newRows = newDateRows(date, desired.filter(e => e.date === date), opening);
        appended.push(...newRows);
        prior = `='${actualTitle}'!G${rows.length + appended.length}`;
      }
      const end = rows.length + appended.length;
      const requests: any[] = [];
      if (end > sheet.properties.gridProperties.rowCount) requests.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: end + 100 } }, fields: 'gridProperties.rowCount' } });
      requests.push({ updateCells: { start: { sheetId, rowIndex: rows.length, columnIndex: 0 }, rows: appended.map(values => ({ values: values.map(value => typeof value === 'string' && value.startsWith('=') ? formula(value) : cell(value)) })), fields: 'userEnteredValue' } });
      await gateway(':batchUpdate', 'POST', { requests });
      rows = await read(); blocks = monthBlocks(rows, title);
    }
    const insertions: { row: number; count: number }[] = [];
    for (const block of blocks.filter(b => b.date >= EXPENSE_FIRST_DATE)) {
      const items = desired.filter(e => e.date === block.date);
      if (items.length && (block.categories.length !== 8 || block.total < 0 || block.closing < 0)) throw new Error(`Daily format is incomplete for ${block.date} in ${actualTitle}; manual data was not replaced.`);
      for (const group of block.categories) {
        const slots = rows.slice(group.start, group.subtotal).filter(r => isEmptySlot(r) || isSoftwareRow(r)).length;
        const shortage = groupEntries(items, group.category).length - slots;
        if (shortage > 0) insertions.push({ row: group.subtotal, count: shortage });
      }
    }
    if (insertions.length) {
      // Insert A:I only; monthly summaries in J onwards never move or get overwritten.
      await gateway(':batchUpdate', 'POST', { requests: [
        { updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: sheet.properties.gridProperties.rowCount + rows.length + insertions.reduce((sum, r) => sum + r.count, 0) } }, fields: 'gridProperties.rowCount' } },
        ...insertions.sort((a,b) => b.row - a.row).map(r => ({ insertRange: { range: { sheetId, startRowIndex: r.row, endRowIndex: r.row + r.count, startColumnIndex: 0, endColumnIndex: 9 }, shiftDimension: 'ROWS' } })),
      ] });
      rows = await read(); blocks = monthBlocks(rows, title);
    }
    const requests: any[] = [];
    const write = (row: number, column: number, values: any[]) => requests.push({ updateCells: { start: { sheetId, rowIndex: row, columnIndex: column }, rows: [{ values }], fields: 'userEnteredValue' } });
    for (const block of blocks.filter(b => b.date >= EXPENSE_FIRST_DATE)) {
      const items = desired.filter(e => e.date === block.date);
      const hasOwned = rows.slice(block.start, block.end).some(isSoftwareRow);
      if (!items.length && !hasOwned) continue;
      for (const group of block.categories) {
        const selected = groupEntries(items, group.category);
        const slots: number[] = [];
        for (let row = group.start; row < group.subtotal; row++) if (isSoftwareRow(rows[row]) || isEmptySlot(rows[row])) slots.push(row);
        for (let i = 0; i < slots.length; i++) {
          const row = slots[i];
          // Column I keeps the sheet's own Cash minus Return formula, as on manual lines.
          const expense = formula(`=F${row + 1}-G${row + 1}`);
          if (selected[i]) { write(row, 0, [...entryCells(selected[i]).slice(0, 8).map(cell), expense]); softwareRows++; }
          else if (isSoftwareRow(rows[row])) write(row, 0, [...Array(8).fill('').map(cell), expense]);
        }
        write(group.subtotal, 8, [formula(`=SUM(I${group.start + 1}:I${group.subtotal})`)]);
      }
      write(block.total, 3, [formula(`=SUM(D${block.start + 1}:D${block.total})`)]);
      write(block.total, 8, [formula('=' + block.categories.map(g => `I${g.subtotal + 1}`).join('+'))]);
      write(block.closing, 6, [formula(`=D${block.total + 1}-I${block.total + 1}`)]);
    }
    if (requests.length) await gateway(':batchUpdate', 'POST', { requests });
    const last = blocks.filter(b => b.closing >= 0).sort((a,b) => a.date.localeCompare(b.date)).pop();
    if (last) previousClosing = `='${actualTitle}'!G${last.closing + 1}`;
  }
  return { expenseRows: softwareRows, expenseMonths: titles.length };
}