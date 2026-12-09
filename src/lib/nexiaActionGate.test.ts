import { describe, it, expect, vi } from "vitest";
import { NexiaActionGate } from "./nexiaActionGate";

const plan = (destructive: boolean) => { const run = vi.fn(async () => ({ saved: true })); return { summary: "x", destructive, run }; };

describe("Nexia confirmation gate", () => {
  it("never runs an action the user has not answered", async () => {
    const gate = new NexiaActionGate(); const p = plan(false);
    gate.propose(p);
    expect(await gate.confirm()).toMatchObject({ error: "user_has_not_answered" });
    expect(p.run).not.toHaveBeenCalled();
    gate.noteUserTurn();
    expect(await gate.confirm()).toMatchObject({ status: "done", saved: true });
    expect(p.run).toHaveBeenCalledTimes(1);
  });
  it("asks twice before a delete, each time needing a new answer from the user", async () => {
    const gate = new NexiaActionGate(); const p = plan(true);
    expect(gate.propose(p).confirmations_required).toBe(2);
    gate.noteUserTurn();
    expect(await gate.confirm()).toMatchObject({ status: "needs_second_confirmation" });
    expect(await gate.confirm()).toMatchObject({ error: "user_has_not_answered" });
    expect(p.run).not.toHaveBeenCalled();
    gate.noteUserTurn();
    expect(await gate.confirm()).toMatchObject({ status: "done" });
    expect(p.run).toHaveBeenCalledTimes(1);
  });
  it("cancel and expiry drop the action", async () => {
    let t = 0; const gate = new NexiaActionGate(() => {}, () => t); const p = plan(true);
    gate.propose(p); gate.cancel(); gate.noteUserTurn();
    expect(await gate.confirm()).toMatchObject({ error: "no_pending_action" });
    gate.propose(p); gate.noteUserTurn(); t = 6 * 60_000;
    expect(await gate.confirm()).toMatchObject({ error: "no_pending_action" });
    expect(p.run).not.toHaveBeenCalled();
  });
});
