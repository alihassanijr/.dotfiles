// The permission engine still owns the question, choices, and every approval key.
// Scroll only the native file preview for the request it is actually showing.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { ReviewWindow } from "../../shared/review-panel/navigation.ts";

export function attachFileReview(pi: ExtensionAPI, ctx: ExtensionContext, tui: TUI) {
  let active: { requestId: string; toolCallId: string; view: ReviewWindow } | undefined;
  const clear = () => {
    active = undefined;
    tui.requestRender();
  };
  const show = pi.events.on("permission-focus:show", (data) => {
    const event = data as { requestId?: string; toolCallId?: string } | null;
    if (!event?.requestId || !event.toolCallId) return;
    active = { requestId: event.requestId, toolCallId: event.toolCallId, view: new ReviewWindow() };
    tui.requestRender();
  });
  const decision = pi.events.on("permissions:decision", (data) => {
    const event = data as { requestId?: string } | null;
    if (active && active.requestId === event?.requestId) clear();
  });
  const finished = pi.on("tool_execution_end", ({ toolCallId }) => {
    if (active?.toolCallId === toolCallId) clear();
  });
  const input = ctx.ui.onTerminalInput((data) => {
    if (!active?.view.scrollable || isKeyRelease(data)) return;
    // j/k, arrows and letter keys belong to the permission dialog, not the diff.
    if (matchesKey(data, "pageUp")) active.view.scroll("pageUp");
    else if (matchesKey(data, "pageDown")) active.view.scroll("pageDown");
    else return;
    tui.requestRender();
    return { consume: true };
  });
  return {
    current(toolCallId: unknown) {
      return active && active.toolCallId === toolCallId ? active.view : undefined;
    },
    dispose() {
      input();
      finished();
      decision();
      show();
      active = undefined;
    },
  };
}

export type FileReview = ReturnType<typeof attachFileReview>;
