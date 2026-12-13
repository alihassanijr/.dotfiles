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

const PassToEngine: FocusVerdict = { kind: "defer" };
const Cancelled: FocusVerdict = { kind: "deny", reason: "Permission review cancelled." };

export class FocusQueue {
  private readonly pending = new Map<string, PendingRequest>();
  private readonly batchCalls = new Set<string>();
  private batchReleased = false;
  private readonly report: (count: number, holding: boolean, unfinished: number) => void;
  private holding = false;
  private closed = false;

  constructor(report: (count: number, holding: boolean, unfinished: number) => void) {
    this.report = report;
  }

  get waitingForReview(): boolean { return this.holding; }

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
    this.report(this.pending.size, this.holding, this.batchReleased ? this.batchCalls.size : 0);
  }

  async enter(request: FocusRequest, composing: boolean, signal?: AbortSignal): Promise<FocusVerdict> {
    if (this.closed || signal?.aborted) return Cancelled;
    const covered = this.batchReleased && this.batchCalls.has(request.toolCallId ?? "");
    // A released batch can momentarily have no asks. An unrelated call gets no such release.
    const hold = !covered && (this.holding || (composing && (!this.pending.size || this.batchReleased)));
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
      this.holding = true;
      this.publish();
    });
  }

  // Release the whole batch in arrival order. Only the engine's decision removes a live ask.
  review(): void {
    if (!this.holding) return;
    this.holding = false;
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
      this.holding = Array.from(this.pending.values()).some((other) => other.resume !== undefined);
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
    this.holding = false;
    for (const entry of this.pending.values()) entry.resume?.(Cancelled);
    this.pending.clear();
  }
}
