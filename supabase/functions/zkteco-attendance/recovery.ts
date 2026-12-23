/** Request overlapping logs on reconnect and hourly, including same-day offline punches. */
export function recoveryDue(lastRequest: string | null, lastSeen: string | null, now: number) {
  const request = lastRequest ? Date.parse(lastRequest) : 0;
  const seen = lastSeen ? Date.parse(lastSeen) : 0;
  return !request || now - request >= 3600_000 || (!!seen && now - seen >= 300_000 && now - request >= 300_000);
}

export function recoveryCommand(newest: string | null, now: number) {
  const day = (ms: number) => new Date(ms + 5 * 3600_000).toISOString().slice(0, 10);
  const start = newest ? day(Date.parse(newest) - 24 * 3600_000) : day(now - 7 * 24 * 3600_000);
  return `C:${Math.floor(now / 1000)}:DATA QUERY ATTLOG StartTime=${start} 00:00:00\tEndTime=${day(now + 24 * 3600_000)} 00:00:00\n`;
}