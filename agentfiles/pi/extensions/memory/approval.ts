import type { Change } from "../../shared/review-panel/diff.ts";

// The ordinary tool gate still owns dispatch. Only the two files of a validated save share
// a decision here. A memory grant is never a permission-engine grant for another tool.
export type Scope = "PATH" | "PROJECT" | "GLOBAL";
export type Mode = "manual" | "auto-edit" | "auto-run";
export type Decision = "no" | "once" | "session";

export interface Preview {
  question: string;
  target: string;
  note: Change;
  index: Change;
  allowSession: boolean;
}

export interface Policy {
  mode: Mode;
  checkPermission(surface: string, value: string): {
    state: "allow" | "ask" | "deny";
    matchedPattern?: string;
    ruleFloor?: string;
  };
}

// Session-local queries on Pi's synchronous event bus. Neither request carries note contents.
export interface PolicyRequest {
  sessionId: string;
  policy?: Policy;
}

export interface FocusRequest {
  sessionId: string;
  toolCallId: string;
  signal?: AbortSignal;
  ready?: Promise<boolean>;
}

// Return true for a specifically protected ask: never turn it into a session or auto grant.
// The configured blanket edit/write and external-directory asks use the memory matrix.
export function checkFile(policy: Policy, file: string, action: "read" | "write" | "edit",
  external: boolean): boolean {
  const direction = action === "read" ? "read" : "write";
  const surfaces = [action, `path_${direction}`];
  if (external) surfaces.push(`external_directory_${direction}`);
  let protectedAsk = false;
  for (const surface of surfaces) {
    const result = policy.checkPermission(surface, file);
    if (!result || result.ruleFloor || (result.state !== "allow" && result.state !== "ask")) {
      throw new Error(`Memory access denied: ${surface} ${file}`);
    }
    if (result.state === "ask" && (surface.startsWith("path_") ||
        (result.matchedPattern && !/^\*+$/.test(result.matchedPattern)))) protectedAsk = true;
  }
  return protectedAsk;
}

export class MemoryApprovals {
  private readonly grants = new Set<string>();

  clear(): void { this.grants.clear(); }

  // Keys include the scope and the resolved root, not just the project list or current mode.
  requirement(scope: Scope, root: string, always: boolean, mode: Mode, protectedAsk: boolean) {
    if (scope === "GLOBAL" || always || protectedAsk) return "always";
    if (scope === "PATH" && mode === "auto-run") return "automatic";
    return this.grants.has(`${scope}:${root}`) ? "automatic" : "ask";
  }

  // Called only after both writes and read-back verification succeeded.
  remember(scope: Scope, root: string): void {
    if (scope !== "GLOBAL") this.grants.add(`${scope}:${root}`);
  }
}
