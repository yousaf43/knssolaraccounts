import { revenueFormula, STOCK_TAB, TABS, type Row, type buildSheetSnapshot } from './model.ts';

const cell = (value: string | number) => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } });

export async function writeSheetSnapshot(snapshot: ReturnType<typeof buildSheetSnapshot>, stock: { name: string; qty: number; cost: number }[], gateway: (path: string, method?: string, body?: unknown) => Promise<any>) {
    const metadata = await gateway('?fields=sheets.properties');
    const sheets: Row[] = metadata.sheets || [];
    let nextId = Math.max(0, ...sheets.map(sheet => sheet.properties.sheetId)) + 1;
    const tabIds: Record<string, number> = {};
    const newTabs = new Set<string>();
    const setup: Row[] = [];
    const rowCount = Math.max(1000, snapshot.products.length + 1, new Set(snapshot.products.map(row => row.product)).size + 3);
    for (const title of Object.values(TABS)) {
      const existing = sheets.find(sheet => sheet.properties.title === title);
      const id = existing?.properties.sheetId ?? nextId++;
      tabIds[title] = id;
      if (!existing) {
        newTabs.add(title);
        setup.push({ addSheet: { properties: { sheetId: id, title, hidden: title === TABS.data, gridProperties: { rowCount: title === TABS.data ? rowCount : 30, columnCount: 8 } } } });
      } else if (title === TABS.data && existing.properties.gridProperties.rowCount < rowCount) {
        setup.push({ updateSheetProperties: { properties: { sheetId: id, gridProperties: { rowCount } }, fields: 'gridProperties.rowCount' } });
      }
    }
    const stockRows = Math.max(1000, STOCK_TAB.firstRow + stock.length);
    const stockTab = sheets.find(sheet => sheet.properties.sheetId === STOCK_TAB.id);
    if (!stockTab) setup.push({ addSheet: { properties: { sheetId: STOCK_TAB.id, title: STOCK_TAB.title, gridProperties: { rowCount: stockRows, columnCount: 3 } } } });
    else if (stockTab.properties.gridProperties.rowCount < stockRows) setup.push({ updateSheetProperties: { properties: { sheetId: STOCK_TAB.id, gridProperties: { rowCount: stockRows } }, fields: 'gridProperties.rowCount' } });
    const stockEnd = Math.max(stockRows, stockTab?.properties.gridProperties.rowCount || 0);
    if (setup.length) await gateway(':batchUpdate', 'POST', { requests: setup });
    const requests: Row[] = [];
    const write = (title: string, row: number, column: number, values: (string | number)[][]) => requests.push({ updateCells: { start: { sheetId: tabIds[title], rowIndex: row, columnIndex: column }, rows: values.map(values => ({ values: values.map(cell) })), fields: 'userEnteredValue' } });
    const syncedAt = new Date().toISOString();
    write(TABS.unpaid, 0, 0, [['037 · Unpaid Sale Invoices/Credits'], [''], ['Total Outstanding (PKR)', snapshot.outstanding], [''], ['Last Updated (UTC)', syncedAt]]);
    write(TABS.sales, 0, 0, [['085 · Product Sale Detail (By Product)']]);
    ['Search Product', 'Category', 'Product', 'From Date', 'To Date'].forEach((label, index) => write(TABS.sales, index + 2, 0, [[label]]));
    if (newTabs.has(TABS.sales)) write(TABS.sales, 2, 1, [[''], ['All'], ['All'], [''], ['']]);
    write(TABS.sales, 8, 0, [['Total Revenue (PKR)']]);
    write(TABS.sales, 10, 0, [['Last Updated (UTC)', syncedAt]]);
    const categories = ['All', ...new Set(snapshot.products.map(row => row.category))].sort((a, b) => a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b));
    const products = ['All', ...new Set(snapshot.products.map(row => row.product))].sort((a, b) => a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b));
    const raw = [['Date', 'Product', 'Category', 'Revenue', '', '', 'Categories', 'Products'], ...Array.from({ length: Math.max(snapshot.products.length, categories.length, products.length) }, (_, i) => {
      const sale = snapshot.products[i];
      return [sale?.date ?? '', sale?.product ?? '', sale?.category ?? '', sale?.revenue ?? '', '', '', categories[i] || '', products[i] || ''];
    })];
    // Range-based update clears old tail rows atomically; filtering never includes a stale sale.
    requests.push({ updateCells: { range: { sheetId: tabIds[TABS.data], startRowIndex: 0, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: 8 }, rows: raw.map(values => ({ values: values.map(cell) })), fields: 'userEnteredValue' } });
    if (!stockTab) requests.push({ updateCells: { start: { sheetId: STOCK_TAB.id, rowIndex: STOCK_TAB.firstRow - 1, columnIndex: 0 }, rows: [{ values: ['ITEM NAMES', 'QTY', 'PRICING'].map(cell) }], fields: 'userEnteredValue' } });
    // Columns A:C only, below the user's headings; the range clears products that no longer exist.
    requests.push({ updateCells: { range: { sheetId: STOCK_TAB.id, startRowIndex: STOCK_TAB.firstRow, endRowIndex: stockEnd, startColumnIndex: 0, endColumnIndex: 3 }, rows: stock.map(row => ({ values: [row.name, row.qty, row.cost].map(cell) })), fields: 'userEnteredValue' } });
    requests.push({ updateCells: { start: { sheetId: tabIds[TABS.sales], rowIndex: 8, columnIndex: 1 }, rows: [{ values: [{ userEnteredValue: { formulaValue: revenueFormula(snapshot.products.length) } }] }], fields: 'userEnteredValue' } });
    const range = (title: string, startRowIndex: number, endRowIndex: number, startColumnIndex = 0, endColumnIndex = 2) => ({ sheetId: tabIds[title], startRowIndex, endRowIndex, startColumnIndex, endColumnIndex });
    for (const title of [TABS.unpaid, TABS.sales]) {
      requests.push({ updateDimensionProperties: { range: { sheetId: tabIds[title], dimension: 'COLUMNS', startIndex: 0, endIndex: 2 }, properties: { pixelSize: 320 }, fields: 'pixelSize' } });
      requests.push({ repeatCell: { range: range(title, 0, 1), cell: { userEnteredFormat: { backgroundColor: { red: 0.06, green: 0.25, blue: 0.48 }, textFormat: { bold: true, fontSize: 14, foregroundColor: { red: 1, green: 1, blue: 1 } }, wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat' } });
      requests.push({ updateDimensionProperties: { range: { sheetId: tabIds[title], dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 54 }, fields: 'pixelSize' } });
      requests.push({ repeatCell: { range: range(title, title === TABS.unpaid ? 2 : 8, title === TABS.unpaid ? 3 : 9), cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 16 }, numberFormat: { type: 'NUMBER', pattern: '#,##0' }, backgroundColor: { red: 0.89, green: 0.95, blue: 1 } } }, fields: 'userEnteredFormat' } });
    }
    requests.push({ repeatCell: { range: range(TABS.sales, 5, 7, 1, 2), cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd-mm-yyyy' } } }, fields: 'userEnteredFormat.numberFormat' } });
    for (const [row, column, count] of [[3, 'G', categories.length], [4, 'H', products.length]] as const) {
      requests.push({ setDataValidation: { range: range(TABS.sales, row, row + 1, 1, 2), rule: { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `='${TABS.data}'!${column}2:${column}${count + 1}` }] }, strict: true, showCustomUi: true } } });
    }
    requests.push({ setDataValidation: { range: range(TABS.sales, 5, 7, 1, 2), rule: { condition: { type: 'DATE_IS_VALID' }, strict: true } } });
    await gateway(':batchUpdate', 'POST', { requests });
    return { ok: true, syncedAt, outstanding: snapshot.outstanding, revenue: snapshot.revenue, stockItems: stock.length };
}
