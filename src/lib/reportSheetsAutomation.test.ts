import { describe, expect, it } from 'vitest';
import { drainSheetChanges, sheetWebhookToken, validSheetWebhook } from '../../supabase/functions/report-sheets/automation';

describe('automatic Google Sheet updates', () => {
  it('syncs without a button request and includes changes arriving during sync', async () => {
    let current = 1;
    let total = 100;
    const writes: number[] = [];
    let savedRevision = 0;
    await drainSheetChanges(async () => current, async () => {
      writes.push(total);
      if (writes.length === 1) { current = 2; total = 250; }
      return total;
    }, async revision => { savedRevision = revision; return revision === current; }, async () => {});
    expect(writes).toEqual([100, 250]);
    expect(savedRevision).toBe(2);
  });
  it('does not keep syncing after the accounting change queue is empty', async () => {
    let writes = 0;
    await drainSheetChanges(async () => 4, async () => ++writes, async revision => revision === 4, async () => {});
    expect(writes).toBe(1);
  });
  it('allows only the purpose-bound server webhook token', async () => {
    const token = await sheetWebhookToken('test-only-service-key');
    expect(await validSheetWebhook(token, 'test-only-service-key')).toBe(true);
    expect(await validSheetWebhook('test-only-service-key', 'test-only-service-key')).toBe(false);
    expect(await validSheetWebhook(token, 'another-test-key')).toBe(false);
    expect(await validSheetWebhook(null, 'test-only-service-key')).toBe(false);
    expect(await validSheetWebhook(token, 'rotated-runtime-key', token)).toBe(true);
    expect(await validSheetWebhook('wrong', 'rotated-runtime-key', token)).toBe(false);
  });
});