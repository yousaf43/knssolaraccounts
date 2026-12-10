/** Confirmation gate for Nexia's write actions: nothing runs until the user has answered, and deletes need two separate answers. */
export type NexiaPlan = { summary: string; destructive: boolean; run: () => Promise<Record<string, unknown>> };
export type PendingAction = { id: string; summary: string; destructive: boolean; confirmations: number; required: number };

const EXPIRY_MS = 5 * 60_000;

export class NexiaActionGate {
  private pending: (PendingAction & { run: NexiaPlan["run"]; turn: number; at: number }) | null = null;
  private turn = 0;
  private busy = false;
  private approvedTurn = -1;
  constructor(private onChange: (pending: PendingAction | null) => void = () => {}, private now: () => number = Date.now) {}

  /** Call once for every real user message, spoken sentence or button press. */
  noteUserTurn(approved = false) { this.turn++; this.approvedTurn = approved ? this.turn : -1; }

  current(): PendingAction | null {
    if (this.pending && this.now() - this.pending.at > EXPIRY_MS) this.set(null);
    if (!this.pending) return null;
    const { id, summary, destructive, confirmations, required } = this.pending;
    return { id, summary, destructive, confirmations, required };
  }

  private set(next: typeof this.pending) { this.pending = next; this.onChange(this.current()); }

  propose(plan: NexiaPlan) {
    if (this.busy || this.current()) return { status: "action_already_pending", action: this.current()?.summary, instruction: "Ask the user to confirm or cancel the existing action first." };
    const required = plan.destructive ? 2 : 1;
    this.set({ id: Math.random().toString(36).slice(2, 8), summary: plan.summary, destructive: plan.destructive, confirmations: 0, required, run: plan.run, turn: this.turn, at: this.now() });
    return {
      status: "needs_confirmation", confirmations_required: required, action: plan.summary,
      instruction: plan.destructive
        ? "Nothing has been deleted. Tell the user exactly what will be deleted and ask if they are sure. After they say yes call confirm_action; you will then have to ask a second time."
        : "Nothing has been saved yet. Read these details back to the user and ask for a yes. Only after they say yes call confirm_action.",
    };
  }

  async confirm() {
    const p = this.pending && this.current() ? this.pending : null;
    if (!p) return { error: "no_pending_action", instruction: "There is nothing waiting. Start the action again." };
    if (this.busy) return { error: "already_running" };
    if (this.turn <= p.turn) return { error: "user_has_not_answered", instruction: "You must ask the user and wait for their own answer before confirming. Ask now and stop." };
    if (this.approvedTurn !== this.turn) return { error: "explicit_confirmation_required", instruction: "The user's latest answer did not explicitly approve this action. Ask for a clear yes and wait." };
    p.confirmations++; p.turn = this.turn;
    if (p.confirmations < p.required) {
      this.onChange(this.current());
      return { status: "needs_second_confirmation", action: p.summary, instruction: "Still nothing deleted. Ask the user one more time, clearly, e.g. 'Pakka delete kar doon? Yeh record list se hat jayega.' Only after a second yes call confirm_action again." };
    }
    this.busy = true;
    try {
      const result = await p.run();
      this.set(null);
      return result.error ? result : { status: "done", action: p.summary, ...result };
    } catch (e) {
      this.set(null);
      return { error: e instanceof Error ? e.message : "The action failed and nothing was changed." };
    } finally { this.busy = false; }
  }

  cancel() {
    const had = !!this.pending;
    this.set(null);
    return had ? { status: "cancelled" } : { error: "no_pending_action" };
  }
}
