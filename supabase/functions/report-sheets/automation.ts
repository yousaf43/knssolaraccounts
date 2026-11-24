// A purpose-bound webhook credential; never accept a service-role JWT from callers.
export async function sheetWebhookToken(serviceKey: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`report-sheets-webhook:${serviceKey}`));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function validSheetWebhook(provided: string | null, serviceKey: string, configuredToken?: string): Promise<boolean> {
  if (!provided || (!serviceKey && !configuredToken)) return false;
  const expected = configuredToken || await sheetWebhookToken(serviceKey);
  if (provided.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index++) mismatch |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  return mismatch === 0;
}

export async function drainSheetChanges(
  revision: () => Promise<number>,
  sync: () => Promise<unknown>,
  finish: (revision: number) => Promise<boolean>,
  pause: () => Promise<void>,
): Promise<unknown> {
  let result: unknown;
  // The lease owner drains changes that arrived during the preceding snapshot.
  // This is bounded queue processing, not continuous database polling.
  for (let attempt = 0; attempt < 12; attempt++) {
    await pause();
    const current = await revision();
    result = await sync();
    if (await finish(current)) return result;
  }
  return result;
}