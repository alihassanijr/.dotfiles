// Let the user finish typing before the permission engine presents its normal dialogs.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, matchesKey } from "@earendil-works/pi-tui";
import type { FocusRequest as MemoryFocus } from "../memory/approval.ts";
import { FocusQueue, type FocusRequest, type FocusVerdict } from "./queue.ts";

const Name = "permission-focus";
const Sequence = "\\r";
// Session service published by @gotgenes/pi-permission-system 51.1.0. The extensions need
// not resolve each other's npm dependencies from their independently symlinked directories.
const Services = Symbol.for("@gotgenes/pi-permission-system:session-services");
interface PermissionService {
  registerAuthorizer(name: string, review: (request: FocusRequest) => Promise<FocusVerdict>): () => void;
}

export default function permissionFocus(pi: ExtensionAPI): void {
  let session: ReturnType<typeof startSession> | undefined;
  pi.on("session_start", (_event, ctx) => {
    session = startSession(ctx);
    session.attach(); // The engine may already have emitted ready in its session_start handler.
  });
  pi.events.on("permissions:ready", (data) => {
    if (session && session.id === (data as { sessionId?: string } | null)?.sessionId) session.attach();
  });
  pi.events.on("permissions:ui_prompt", (data) => {
    const event = data as { requestId?: string; forwarding?: unknown } | null;
    if (!event?.requestId || event.forwarding) return;
    const toolCallId = session?.queue.reviewingCall(event.requestId);
    if (toolCallId) pi.events.emit("permission-focus:show", { requestId: event.requestId, toolCallId });
  });
  pi.events.on("permissions:decision", (data) => {
    const id = (data as { requestId?: string } | null)?.requestId;
    if (id) session?.queue.finish(id);
  });
  // One preview covers the whole save. The normal tool_execution_end retires this request.
  pi.events.on("memory:focus", (data) => {
    const request = data as MemoryFocus;
    if (session && request.sessionId === session.id) request.ready = session.wait(request);
  });
  pi.on("message_end", ({ message }) => {
    if (message.role !== "assistant") return;
    const calls = message.content.filter((part) => part.type === "toolCall");
    session?.queue.beginBatch(calls.map((call) => call.id));
  });
  pi.on("tool_execution_start", ({ parentToolCallId, toolCallId }) => {
    if (parentToolCallId) session?.queue.startNestedCall(parentToolCallId, toolCallId);
  });
  pi.on("tool_execution_end", (event) => session?.queue.finishTool(event.toolCallId));
  pi.on("turn_end", () => session?.queue.endBatch());
  pi.on("session_shutdown", () => {
    session?.close();
    session = undefined;
  });
  pi.registerCommand("review-permissions", {
    description: "Open pending permission dialogs without approving any request",
    handler: async () => { session?.queue.review(); },
  });
}

function startSession(ctx: ExtensionContext) {
  const id = ctx.sessionManager.getSessionId();
  const interactive = ctx.mode === "tui";
  let reviewing = false;
  let leader: { draft: string } | undefined;
  const queue = new FocusQueue((count, holding, unfinished) => {
    reviewing = count > 0 && !holding;
    if (!holding) leader = undefined;
    if (!count && !unfinished) {
      ctx.ui.setStatus(Name, undefined);
      return;
    }
    const parts = count ? [`${count} permission${count === 1 ? "" : "s"} pending`] : [];
    if (holding) parts.push(`${Sequence} to review`);
    else if (count) parts.push("reviewing");
    if (unfinished) parts.push(`${unfinished} batch call${unfinished === 1 ? "" : "s"} unfinished`);
    ctx.ui.setStatus(Name, parts.join(" · "));
  });

  const unsubscribe = interactive ? ctx.ui.onTerminalInput((data) => {
    if (isKeyRelease(data) || reviewing) return undefined;
    // Mouse reports and terminal focus changes are not typing. Leave them to the TUI.
    if (data.startsWith("\x1b[<") || data === "\x1b[I" || data === "\x1b[O") return undefined;
    queue.noteInput();
    const previous = leader;
    leader = undefined;
    if (!queue.waitingForReview) return undefined;
    if (matchesKey(data, "\\")) {
      leader = { draft: ctx.ui.getEditorText() };
    } else if (previous && matchesKey(data, "r")) {
      // Let the focused component handle both keys. A paste, picker or consumed shortcut
      // must not trigger review. Restore the main draft only if those keys landed at its end.
      queueMicrotask(() => {
        if (!queue.waitingForReview || ctx.ui.getEditorText() !== previous.draft + Sequence) return;
        ctx.ui.setEditorText(previous.draft);
        queue.review();
      });
    }
    return undefined;
  }) : undefined;

  let detach: (() => void) | undefined;
  return {
    id,
    queue,
    async wait({ toolCallId, signal }: MemoryFocus) {
      const request = { requestId: `memory:${toolCallId}`, toolCallId };
      const verdict = await queue.enter(request, ctx.ui.getEditorText() !== "", signal);
      return verdict.kind === "defer";
    },
    attach() {
      if (detach) return;
      const services = (globalThis as Record<symbol, unknown>)[Services];
      if (!(services instanceof Map)) return;
      const service = services.get(id) as PermissionService | undefined;
      detach = service?.registerAuthorizer(Name, async (request) => {
        if (!interactive) return { kind: "defer" };
        return queue.enter(request, ctx.ui.getEditorText() !== "", ctx.signal);
      });
    },
    close() {
      queue.close(); // Deny any still-parked asks; never release them into a replacement session.
      unsubscribe?.();
      detach?.();
      if (interactive) ctx.ui.setStatus(Name, undefined);
    },
  };
}
