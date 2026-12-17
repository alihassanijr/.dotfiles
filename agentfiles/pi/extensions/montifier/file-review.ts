// The permission engine still owns the question, choices, and every approval key.
// Pin the active file preview above the dialog so batched tool calls cannot push it off-screen.
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component, type Container, CURSOR_MARKER, isKeyRelease, matchesKey, parseKey,
  stripTerminalSequences, type TUI,
} from "@earendil-works/pi-tui";
import { ReviewWindow } from "../../shared/review-panel/navigation.ts";
import { reviewRows } from "../../shared/review-panel/panel.ts";
import { rowLayout } from "./blocks.ts";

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
  minimized: boolean;
}

function renderReviewPanel(source: ReviewSource, theme: Theme, view: ReviewWindow,
  width: number, height: number, minimized: boolean): string[] {
  const lines = source.render(width);
  const layout = rowLayout(lines, theme);
  if (!layout || layout.gap >= lines.length - 1) return [];
  const { header, gap } = layout;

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
    hint: "Ctrl+F/Ctrl+B page",
    note: minimized ? "zR show" : "zM hide",
    minimized,
  });
}

export function attachFileReview(pi: ExtensionAPI, ctx: ExtensionContext, tui: TUI) {
  const sources = new Map<string, ReviewSource>();
  let active: ActiveReview | undefined;
  let pending: { requestId: string; toolCallId: string } | undefined;
  // A `z` went through to the dialog, which ignores it; the next key may complete zM or zR.
  let folding = false;
  // The engine's dialog draws a text cursor only in its reason box; every key there is text.
  let typing = false;
  // Pi's fullscreen transcript takes its paging keys (Ctrl+F/B in keybindings.json) before any
  // extension listener sees them, unless the focused component captures viewport input. The
  // dialog is focused in the composer slot; it captures them only while the panel can use them.
  let watching = false;
  const capturing = new WeakSet<Component>();
  const capture = (component: Component) => {
    // Leave components that already decide this themselves, such as the editor.
    if (capturing.has(component) || "capturesViewportInput" in component) return;
    capturing.add(component);
    Object.defineProperty(component, "capturesViewportInput", {
      configurable: true,
      get: () => watching && !typing && !!active?.visible && !active.minimized,
    });
  };

  const clear = () => {
    pending = undefined;
    folding = false;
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
      minimized: false,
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
          const rows = renderReviewPanel(current, theme, state.view, width,
            widgetTui.terminal.rows, state.minimized);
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
    // Mouse reports and focus changes are not keys; leave them to the TUI.
    if (!active || isKeyRelease(data) || data.startsWith("\x1b[<") ||
        data === "\x1b[I" || data === "\x1b[O") return;
    if (typing) {
      folding = false;
      return;
    }
    const state = active;
    const folded = folding;
    folding = false;
    if (folded) {
      const key = parseKey(data);
      const minimize = key === "M" || key === "shift+m";
      if (minimize || key === "R" || key === "shift+r") {
        state.minimized = minimize;
        tui.requestRender();
        return { consume: true };
      }
    }
    if (matchesKey(data, "z")) {
      folding = true;
      return;
    }
    // j/k, arrows and letter keys belong to the permission dialog, not the diff. Minimized,
    // Ctrl+F/B reach Pi's transcript scrolling instead.
    if (state.minimized || !state.visible) return;
    if (matchesKey(data, "ctrl+f")) state.view.page(1);
    else if (matchesKey(data, "ctrl+b")) state.view.page(-1);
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
    // Watch the slot the dialog replaces the composer in. Returns the undo.
    watchComposer(composer: Container): () => void {
      const render = composer.render;
      const watched = (width: number) => {
        const lines = render.call(composer, width);
        typing = lines.some((line) => line.includes(CURSOR_MARKER));
        for (const child of composer.children) capture(child);
        return lines;
      };
      composer.render = watched;
      watching = true;
      return () => {
        if (composer.render === watched) composer.render = render;
        watching = false;
        typing = false;
      };
    },
    isReviewing(toolCallId: string): boolean {
      return active?.toolCallId === toolCallId && !active.minimized && !active.renderedEmpty;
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
