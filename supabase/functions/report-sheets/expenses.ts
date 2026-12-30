export const EXPENSE_SHEET_ID = '1rIHVL8C68babpAsUjTAzZWlL9t2w5pwZ-RuILwqbH-g';
export const EXPENSE_FIRST_DATE = '2026-12-01';
export const SOFTWARE_MARKER = 'CloudBooks:';
export const EXPENSE_CATEGORIES = [
  'FUEL AND TRANSPORTATION', 'OFFICE SUPPLIES', 'BILLS & BILTY',
  'MATERIAL DELIVERY AND TRAVEL EXP.', 'REPAIR, MAINTENANCE & OTHERS REPLACEMENT',
  'MISCELLANEOUS', 'MATERIAL PURCHASE', "OTHER'S",
] as const;
export type SheetValue = string | number;
export type ExpenseEntry = { id: string; date: string; category: number; description: string; recipient: string; amount: number; incoming: boolean };
const normalize = (value: unknown) => String(value || '').trim().toLowerCase();
export function expenseCategory(value: unknown): number {
  const name = normalize(value);
  if (name === 'fuel and transportation') return 1;
  if (name === 'office' || name === 'office supplies') return 2;
  if (name === 'bills and bilties' || name === 'bills & bilty') return 3;
  if (name === 'travel' || name.startsWith('material delivery and travel')) return 4;
  if (name.includes('maintenance') || name.includes('replacement')) return 5;
  if (name === 'miscellaneous') return 6;
  if (name === 'material purchase') return 7;
  return 8;
}
export function expenseEntries(expenses: Record<string, any>[], ledger: Record<string, any>[]): ExpenseEntry[] {
  const valid = (r: Record<string, any>) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date >= EXPENSE_FIRST_DATE && Number.isFinite(Number(r.amount));
  return [
    ...expenses.filter(r => valid(r) && normalize(r.payment_method) === 'cash').map(r => ({
      id: `expense:${r.id}`, date: r.date, category: expenseCategory(r.nominal_account || r.category),
      description: String(r.description || ''), recipient: String(r.cash_given_to || ''), amount: Number(r.amount), incoming: false,
    })),
    ...ledger.filter(r => valid(r) && normalize(r.bank) === 'petty cash' && ['incoming', 'outgoing'].includes(r.type)).map(r => ({
      id: `ledger:${r.id}`, date: r.date, category: 8, description: String(r.description || ''), recipient: '', amount: Number(r.amount), incoming: r.type === 'incoming',
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
export function monthTitle(date: string) {
  return ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][Number(date.slice(5, 7)) - 1] + date.slice(2, 4);
}
export function displaySheetDate(date: string) {
  const [year, month, day] = date.split('-');
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
  return `${day}-${month}-${year} (${weekday})`;
}
export type DateBlock = { date: string; start: number; end: number; categories: { category: number; start: number; subtotal: number }[]; total: number; closing: number };
export function dateBlocks(rows: SheetValue[][]): DateBlock[] {
  const blocks: DateBlock[] = [];
  rows.forEach((r, index) => {
    const match = String(r[1] || '').match(/^(\d{2})-(\d{2})-(\d{4})\b/);
    if (match) blocks.push({ date: `${match[3]}-${match[2]}-${match[1]}`, start: index, end: rows.length, categories: [], total: -1, closing: -1 });
  });
  blocks.forEach((block, index) => {
    block.end = blocks[index + 1]?.start ?? rows.length;
    let start = block.start + 1;
    for (let row = start; row < block.end; row++) {
      const r = rows[row];
      const category = Number(r?.[2]);
      if (category >= 1 && category <= 8 && String(r?.[4] || '').trim()) {
        block.categories.push({ category, start, subtotal: row });
        start = row + 1;
      }
      if (normalize(r?.[2]) === 'total budget') block.total = row;
      if (normalize(r?.[2]) === 'cash on hand') { block.closing = row; block.end = row + 1; break; }
    }
  });
  return blocks;
}
export function isSoftwareRow(row: SheetValue[]) { return String(row?.[0] || '').startsWith(SOFTWARE_MARKER); }
export function isEmptySlot(row: SheetValue[]) {
  return !row?.[0] && row.slice(1, 8).every(value => value === '' || value == null || value === 0);
}
export function entryCells(entry: ExpenseEntry): SheetValue[] {
  return entry.incoming
    ? [SOFTWARE_MARKER + entry.id, '', entry.description, entry.amount, '', '', '', '', '']
    : [SOFTWARE_MARKER + entry.id, '', '', '', entry.recipient, entry.amount, '', entry.description, entry.amount];
}
// Only software-owned rows or empty slots are writable. Manual lines are never replaced.
export function groupEntries(entries: ExpenseEntry[], category: number) {
  return entries.filter(e => e.incoming ? category === 1 : e.category === category);
}
export function newDateRows(date: string, entries: ExpenseEntry[], opening: SheetValue): SheetValue[][] {
  const rows: SheetValue[][] = [['', displaySheetDate(date), 'Opening', opening, '', '', '', '', '']];
  for (let category = 1; category <= 8; category++) {
    for (let i = 0; i < Math.max(2, groupEntries(entries, category).length); i++) rows.push(Array(9).fill(''));
    rows.push(['', '', category, '', EXPENSE_CATEGORIES[category - 1], '', '', '', '']);
  }
  rows.push(['', '', 'TOTAL BUDGET', '', '', '', '', 'TOTAL EXPENDITURE', '']);
  rows.push(['', '', 'CASH ON HAND', '', '', '', '', '', '']);
  return rows;
}
// Headings inside a month tab sometimes carry a mistyped month (03-11-2026 in DEC26); the tab decides the month, the heading the day.
export function monthBlocks(rows: SheetValue[][], title: string): DateBlock[] {
  const month = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'].indexOf(title.slice(0, 3)) + 1;
  const prefix = `20${title.slice(3)}-${String(month).padStart(2, '0')}-`;
  const seen = new Set<string>();
  return dateBlocks(rows).map(block => ({ ...block, date: month ? prefix + block.date.slice(8) : block.date }))
    .filter(block => !seen.has(block.date) && !!seen.add(block.date));
}
