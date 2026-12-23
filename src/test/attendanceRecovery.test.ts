import { describe, expect, it } from "vitest";
import { recoveryCommand, recoveryDue } from "../../supabase/functions/zkteco-attendance/recovery";

const now = Date.parse("2026-12-23T09:55:00Z");
describe("offline biometric recovery", () => {
  it("requests logs immediately when recovery has never run", () => {
    expect(recoveryDue(null, "2026-12-23T09:54:50Z", now)).toBe(true);
  });
  it("recovers same-day offline punches even with recent successful punches", () => {
    const command = recoveryCommand("2026-12-23T09:30:00Z", now);
    expect(command).toContain("StartTime=2026-12-22 00:00:00");
    expect(command).toContain("EndTime=2026-12-24 00:00:00");
  });
  it("requests overlapping logs after a reconnect", () => {
    expect(recoveryDue("2026-12-23T09:40:00Z", "2026-12-23T09:45:00Z", now)).toBe(true);
  });
  it("does not repeatedly request logs on normal heartbeats", () => {
    expect(recoveryDue("2026-12-23T09:50:00Z", "2026-12-23T09:54:50Z", now)).toBe(false);
  });
  it("rechecks hourly even when an edge worker restarts", () => {
    expect(recoveryDue("2026-12-23T08:55:00Z", "2026-12-23T09:54:50Z", now)).toBe(true);
  });
});