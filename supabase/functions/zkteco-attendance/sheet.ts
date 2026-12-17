// Daily attendance tab of the user's "Attendance FingerPrint Machine" Google Sheet.
// Pure helpers first (unit-tested), the gateway writer below.
export const ATTENDANCE_SHEET = { id: '1LNgFz0w-Mp0mV69LS4AFuboMy9RKwSTimxH8W8-i0DE', tabId: 0 };
export const ATTENDANCE_HEADINGS = ['Date', 'Employee', 'Check In', 'Check Out', 'Worked Hours', 'Overtime Hours', 'Status'];

// Same defaults as the HR attendance screen: 12:00 splits in/out, 18:00 ends the shift, 30 min before overtime counts.
const CUTOFF = 12 * 60;
const SHIFT_END = 18 * 60;
const MIN_OVERTIME = 30;

export type AttendanceRow = { employee_name?: string | null; date?: string | null; check_in?: string | null; check_out?: string | null; status?: string | null };

const minutes = (time?: string | null) => {
  const match = String(time ?? '').trim().match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
const time12 = (value: number | null) => {
  if (value === null) return '';
  const hour = Math.floor(value / 60) % 24;
  return `${String(hour % 12 || 12).padStart(2, '0')}:${String(value % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
};
const hours = (value: number) => Math.round((value / 60) * 100) / 100;
const displayDate = (date: string) => {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : date;
};

/** One sheet line per employee per day, newest day first. */
export function buildAttendanceRows(records: AttendanceRow[]): (string | number)[][] {
  return [...records]
    .filter(record => record.date)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.employee_name ?? '').localeCompare(String(b.employee_name ?? '')))
    .map(record => {
      let arrive = minutes(record.check_in);
      let leave = minutes(record.check_out);
      if (arrive !== null && leave === null && arrive > CUTOFF) { leave = arrive; arrive = null; }
      if (arrive !== null && leave !== null && leave < arrive) [arrive, leave] = [leave, arrive];
      const paid = !record.status || record.status === 'present' || record.status === 'half-day';
      const worked = paid && arrive !== null && leave !== null ? leave - arrive : 0;
      const extra = paid && leave !== null ? Math.max(0, leave - SHIFT_END) : 0;
      const status = String(record.status || 'present');
      return [
        displayDate(String(record.date)), String(record.employee_name ?? ''), time12(arrive), time12(leave),
        hours(worked), extra >= MIN_OVERTIME ? hours(extra) : 0, status.charAt(0).toUpperCase() + status.slice(1),
      ];
    });
}

const cell = (value: string | number) => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } });

/** Rewrites columns A:G of the attendance tab; other columns stay the user's. */
export async function writeAttendanceSheet(records: AttendanceRow[], gatewayKey: string, connectionKey: string) {
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`https://connector-gateway.lovable.dev/google_sheets/v4/spreadsheets/${ATTENDANCE_SHEET.id}${path}`, {
      method, headers: { Authorization: `Bearer ${gatewayKey}`, 'X-Connection-Api-Key': connectionKey, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`Attendance sheet failed [${response.status}]: ${await response.text()}`);
    return response.json();
  };
  const rows = [ATTENDANCE_HEADINGS, ...buildAttendanceRows(records)];
  const metadata = await call('?fields=sheets.properties');
  const tab = (metadata.sheets || []).find((sheet: any) => sheet.properties.sheetId === ATTENDANCE_SHEET.tabId);
  if (!tab) throw new Error('Attendance sheet tab was not found.');
  const existing = Number(tab.properties.gridProperties?.rowCount) || 0;
  const requests: unknown[] = [];
  if (existing < rows.length) requests.push({ appendDimension: { sheetId: ATTENDANCE_SHEET.tabId, dimension: 'ROWS', length: rows.length - existing + 200 } });
  const tabId = ATTENDANCE_SHEET.tabId;
  requests.push(
    // The range clears lines that no longer exist.
    { updateCells: { range: { sheetId: tabId, startRowIndex: 0, endRowIndex: Math.max(existing, rows.length), startColumnIndex: 0, endColumnIndex: 7 }, rows: rows.map(values => ({ values: values.map(cell) })), fields: 'userEnteredValue' } },
    { repeatCell: { range: { sheetId: tabId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 7 }, cell: { userEnteredFormat: { backgroundColor: { red: 0.06, green: 0.25, blue: 0.48 }, textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } },
    { updateSheetProperties: { properties: { sheetId: tabId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
    { updateDimensionProperties: { range: { sheetId: tabId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 280 }, fields: 'pixelSize' } },
    { updateCells: { start: { sheetId: tabId, rowIndex: 0, columnIndex: 8 }, rows: [{ values: [cell('Last Updated (UTC)'), cell(new Date().toISOString())] }], fields: 'userEnteredValue' } },
  );
  await call(':batchUpdate', 'POST', { requests });
  return rows.length - 1;
}
