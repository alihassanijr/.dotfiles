// The permission engine still owns the question, choices, and every approval key.
// Pin the active file preview above the dialog so batched tool calls cannot push it off-screen.
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import {
  isKeyRelease, matchesKey, stripTerminalSequences, type TUI,
} from "@earendil-works/pi-tui";
import { ReviewWindow } from "../../shared/review-panel/navigation.ts";
import { reviewRows } from "../../shared/review-panel/panel.ts";

const WidgetKey = "montifier:file-review";

export interface ReviewSource {
  tool: "edit" | "write";
  render: (width: number) => readonly string[];
}

interface ActiveReview {
  requestId: string;
  toolCallId: string;
  view: ReviewWindow;
  visible: boolean;
  renderedEmpty: boolean;
}

function renderReviewPanel(source: ReviewSource, theme: Theme, view: ReviewWindow,
  width: number, height: number): string[] {
  const lines = source.render(width);
  const titleAnsi = theme.getFgAnsi("toolTitle");
  const header = lines.findIndex((row) => row.includes(titleAnsi));
  if (header < 0) return [];

  const gap = lines.findIndex((row, index) =>
    index > header && !stripTerminalSequences(row).trim());
  if (gap < 0 || gap >= lines.length - 1) return [];

  // Keep Pi's computed preview, including fuzzy-match context and word-level highlights.
  const target = lines.slice(header, gap).map((row) => stripTerminalSequences(row).trim());
  // Keep wrapped paths accessible and never discard a nonempty final row as padding.
  const start = target.length > 1 ? header : gap + 1;
  const end = stripTerminalSequences(lines[lines.length - 1]).trim()
    ? lines.length
    : lines.length - 1;
  if (start >= end) return [];

  return reviewRows(theme, view, width, height, {
    title: source.tool === "edit" ? "PROPOSED EDIT" : "PROPOSED WRITE",
    target: target.join(" "),
    body: lines.slice(start, end),
    hint: "PgUp/PgDn scroll",
  });
}

export function attachFileReview(pi: ExtensionAPI, ctx: ExtensionContext, tui: TUI) {
  const sources = new Map<string, ReviewSource>();
  let active: ActiveReview | undefined;
  let pending: { requestId: string; toolCallId: string } | undefined;

  const clear = () => {
    pending = undefined;
    if (!active) return;
    active = undefined;
    ctx.ui.setWidget(WidgetKey, undefined);
    tui.requestRender();
  };

  const mount = (requestId: string, toolCallId: string) => {
    pending = undefined;
    const state: ActiveReview = {
      requestId,
      toolCallId,
      view: new ReviewWindow(),
      visible: false,
      renderedEmpty: false,
    };
    active = state;

    ctx.ui.setWidget(WidgetKey, (widgetTui, theme) => ({
      render(width: number): string[] {
        if (active !== state) return [];
        const current = sources.get(state.toolCallId);
        if (!current) {
          state.visible = false;
          return [];
        }
        try {
          const rows = renderReviewPanel(current, theme, state.view, width, widgetTui.terminal.rows);
          const empty = rows.length === 0;
          state.visible = !empty;
          if (empty !== state.renderedEmpty) {
            state.renderedEmpty = empty;
            widgetTui.requestRender();
          }
          return rows;
        } catch {
          state.visible = false;
          if (!state.renderedEmpty) {
            state.renderedEmpty = true;
            widgetTui.requestRender();
          }
          return [];
        }
      },
      invalidate() {},
    }), { placement: "aboveEditor" });
    tui.requestRender();
  };

  const show = pi.events.on("permission-focus:show", (data) => {
    const event = data as { requestId?: string; toolCallId?: string } | null;
    if (!event?.requestId || !event.toolCallId) return;
    if (sources.has(event.toolCallId)) {
      mount(event.requestId, event.toolCallId);
      return;
    }
    clear();
    pending = { requestId: event.requestId, toolCallId: event.toolCallId };
  });

  const decision = pi.events.on("permissions:decision", (data) => {
    const event = data as { requestId?: string } | null;
    if (pending && pending.requestId === event?.requestId) pending = undefined;
    if (active && active.requestId === event?.requestId) clear();
  });

  const finished = pi.on("tool_execution_end", ({ toolCallId }) => {
    sources.delete(toolCallId);
    if (pending?.toolCallId === toolCallId) pending = undefined;
    if (active?.toolCallId === toolCallId) clear();
  });

  const input = ctx.ui.onTerminalInput((data) => {
    if (!active?.visible || !active.view.scrollable || isKeyRelease(data)) return;
    // j/k, arrows and letter keys belong to the permission dialog, not the diff.
    if (matchesKey(data, "pageUp")) active.view.scroll("pageUp");
    else if (matchesKey(data, "pageDown")) active.view.scroll("pageDown");
    else return;
    tui.requestRender();
    return { consume: true };
  });

  return {
    register(toolCallId: string, source: ReviewSource) {
      sources.set(toolCallId, source);
      if (pending?.toolCallId === toolCallId) {
        mount(pending.requestId, toolCallId);
      } else if (active?.toolCallId === toolCallId) {
        tui.requestRender();
      }
    },
    isReviewing(toolCallId: string): boolean {
      return active?.toolCallId === toolCallId && !active.renderedEmpty;
    },
    dispose() {
      input();
      finished();
      decision();
      show();
      sources.clear();
      clear();
    },
  };
}

export type FileReview = ReturnType<typeof attachFileReview>;
