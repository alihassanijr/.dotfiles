// Hold asks before the engine's dialog queue. This reviewer has no way to grant permission.
export type FocusVerdict = { kind: "defer" } | { kind: "deny"; reason: string };

export interface FocusRequest {
  requestId: string;
  toolCallId?: string;
}

interface PendingRequest {
  toolCallId: string | undefined;
  resume?: (verdict: FocusVerdict) => void;
}

const RecentInputMs = 750;
const IdleReviewMs = 5_000;
const PassToEngine: FocusVerdict = { kind: "defer" };
const Cancelled: FocusVerdict = { kind: "deny", reason: "Permission review cancelled." };

export class FocusQueue {
  private readonly pending = new Map<string, PendingRequest>();
  private readonly batchCalls = new Set<string>();
  private batchReleased = false;
  private readonly report: (count: number, holding: boolean, unfinished: number) => void;
  private readonly startedAt = Date.now();
  private lastInput?: number;
  private reviewTimer?: ReturnType<typeof setTimeout>;
  private closed = false;
  // Set while the composer is replaced by a view that cannot take a dialog (Montifier's Vim
  // mode): every new ask is held, a released batch's too, and nothing is released.
  private paused = false;

  constructor(report: (count: number, holding: boolean, unfinished: number) => void) {
    this.report = report;
  }

  get waitingForReview(): boolean { return this.reviewTimer !== undefined; }

  // The engine's UI event identifies a request, not the tool row that produced it.
  reviewingCall(requestId: string): string | undefined {
    const entry = this.pending.get(requestId);
    return entry && !entry.resume ? entry.toolCallId : undefined;
  }

  // Only input extends the deadline, never another permission request.
  noteInput(): void {
    this.lastInput = Date.now();
    if (this.waitingForReview) this.scheduleReview(IdleReviewMs);
  }

  pause(): void {
    this.paused = true;
    this.publish();
  }

  // Ends a pause as a keystroke would: the usual idle rule then decides when held asks open.
  unpause(): void {
    if (!this.paused) return;
    this.paused = false;
    this.noteInput();
    this.publish();
  }

  private scheduleReview(delayMs: number): void {
    clearTimeout(this.reviewTimer);
    this.reviewTimer = setTimeout(() => this.review(), delayMs);
  }

  private cancelTimer(): void {
    clearTimeout(this.reviewTimer);
    this.reviewTimer = undefined;
  }

  // Pi announces all calls in the assistant message before it prepares them one at a time.
  beginBatch(ids: readonly string[]): void {
    this.endBatch();
    for (const id of ids) this.batchCalls.add(id);
  }

  startNestedCall(parent: string, id: string): void {
    if (!this.batchCalls.has(parent)) return;
    this.batchCalls.add(id);
    if (this.batchReleased) this.publish();
  }

  endBatch(): void {
    this.batchCalls.clear();
    if (this.batchReleased) {
      this.batchReleased = false;
      this.publish();
    }
  }

  private publish(): void {
    this.report(this.pending.size, this.waitingForReview, this.batchReleased ? this.batchCalls.size : 0);
  }

  async enter(request: FocusRequest, hasDraft: boolean, signal?: AbortSignal): Promise<FocusVerdict> {
    if (this.closed || signal?.aborted) return Cancelled;
    // A restored draft gets at most five seconds from session start, even without a keystroke.
    const idleMs = Math.max(0, Date.now() - (this.lastInput ?? this.startedAt));
    const composing = hasDraft ? idleMs < IdleReviewMs :
      this.lastInput !== undefined && idleMs < RecentInputMs;
    const covered = this.batchReleased && this.batchCalls.has(request.toolCallId ?? "");
    // A released batch can momentarily have no asks. An unrelated call gets no such release.
    const hold = this.paused || (!covered && (this.waitingForReview ||
      (composing && (!this.pending.size || this.batchReleased))));
    const entry: PendingRequest = { toolCallId: request.toolCallId };
    this.pending.set(request.requestId, entry);
    if (!hold) {
      this.publish();
      return PassToEngine;
    }

    return new Promise<FocusVerdict>((resolve) => {
      const abort = () => this.finish(request.requestId);
      entry.resume = (verdict) => {
        signal?.removeEventListener("abort", abort);
        delete entry.resume;
        resolve(verdict);
      };
      signal?.addEventListener("abort", abort, { once: true });
      if (!this.waitingForReview) this.scheduleReview(IdleReviewMs - idleMs);
      this.publish();
    });
  }

  // Release the whole batch in arrival order. Only the engine's decision removes a live ask.
  review(): void {
    // Paused, a due review waits for unpause, which starts the clock again.
    if (!this.waitingForReview || this.paused) return;
    this.cancelTimer();
    for (const entry of this.pending.values()) {
      if (!entry.resume) continue;
      if (this.batchCalls.has(entry.toolCallId ?? "")) this.batchReleased = true;
      entry.resume(PassToEngine);
    }
    this.publish();
  }

  finish(id: string): void {
    if (this.retire(id)) this.publish();
  }

  private retire(id: string): boolean {
    const entry = this.pending.get(id);
    if (!entry) return false;
    this.pending.delete(id);
    if (entry.resume) {
      entry.resume(Cancelled);
      if (!Array.from(this.pending.values()).some((other) => other.resume)) this.cancelTimer();
    }
    return true;
  }

  // Also retire a call that ended with a gate error rather than a decision for this request ID.
  finishTool(toolCallId: string): void {
    let changed = this.batchCalls.delete(toolCallId) && this.batchReleased;
    if (!this.batchCalls.size) this.batchReleased = false;
    for (const [id, entry] of this.pending) {
      if (entry.toolCallId === toolCallId) {
        this.retire(id);
        changed = true;
      }
    }
    if (changed) this.publish();
  }

  close(): void {
    this.closed = true;
    this.batchCalls.clear();
    this.batchReleased = false;
    this.cancelTimer();
    for (const entry of this.pending.values()) entry.resume?.(Cancelled);
    this.pending.clear();
  }
}
