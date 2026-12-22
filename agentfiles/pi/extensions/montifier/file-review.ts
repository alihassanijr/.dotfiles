// The permission engine still owns the question, choices, and every approval key.
// Pin the active file preview above the dialog so batched tool calls cannot push it off-screen.
import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component, type Container, CURSOR_MARKER, isKeyRelease, matchesKey, parseKey,
  stripTerminalSequences, type TUI,
} from "@earendil-works/pi-tui";
import { expandHome } from "../../shared/paths.ts";
import { ReviewWindow } from "../../shared/review-panel/navigation.ts";
import { reviewRows } from "../../shared/review-panel/panel.ts";
import { rowLayout } from "./blocks.ts";
import { activeTranscript } from "./vim/transcript.ts";

const WidgetKey = "montifier:file-review";

export interface ReviewSource {
  tool: "edit" | "write";
  render: (width: number) => readonly string[];
  // Pi shortens a long write preview to 10 lines until its row is expanded.
  setExpanded: (expanded: boolean) => void;
  // The path argument of the call, once its arguments are complete.
  path: () => string | undefined;
}

interface Label {
  title: string;
  target: string;
  created: boolean;
}

interface ActiveReview {
  requestId: string;
  toolCallId: string;
  view: ReviewWindow;
  visible: boolean;
  renderedEmpty: boolean;
  minimized: boolean;
  // Pi's own Ctrl+O setting, last seen. Toggling it resets every row, this one included.
  toolsExpanded: boolean;
  label: Label;
}

// `[edit]`, `[new file]` or `[overwrite]`, and the path: relative inside the working directory,
// absolute elsewhere. Whether a write creates its file is checked when its prompt opens.
function describe(source: ReviewSource, cwd: string): Label {
  const raw = source.path();
  if (!raw) return { title: `[${source.tool}]`, target: "", created: false };
  const file = path.resolve(cwd, expandHome(raw));
  const relative = path.relative(cwd, file);
  const inside = relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  const target = inside ? relative : file;
  if (source.tool === "edit") return { title: "[edit]", target, created: false };
  const created = !fs.existsSync(file);
  return { title: created ? "[new file]" : "[overwrite]", target, created };
}

function renderReviewPanel(source: ReviewSource, theme: Theme, width: number, height: number,
  state: ActiveReview): string[] {
  // Inside the panel's side borders.
  const lines = source.render(Math.max(1, width - 2));
  const layout = rowLayout(lines, theme);
  if (!layout || layout.body >= lines.length) return [];

  // Keep Pi's computed preview, including its fuzzy-match context. The panel's top border
  // replaces Pi's header. Drop trailing blank padding, never a nonempty row.
  const start = layout.body;
  let end = lines.length;
  while (end > start && !stripTerminalSequences(lines[end - 1]).trim()) end--;
  if (start >= end) return [];

  return reviewRows(theme, state.view, width, height, {
    ...state.label,
    body: lines.slice(start, end),
    hint: "j/k line · Ctrl+F/Ctrl+B page · gg/G ends",
    note: state.minimized ? "zR show" : "zM hide",
    minimized: state.minimized,
  });
}

export function attachFileReview(pi: ExtensionAPI, ctx: ExtensionContext, tui: TUI) {
  const sources = new Map<string, ReviewSource>();
  let active: ActiveReview | undefined;
  let pending: { requestId: string; toolCallId: string } | undefined;
  // A `z` went through to the dialog, which ignores it; the next key may complete zM or zR.
  let folding = false;
  // Likewise a first `g`; a second one completes gg.
  let ending = false;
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

  // Hand the row back at Pi's own expansion setting.
  const restore = (state: ActiveReview) => {
    if (state.minimized) activeTranscript()?.closeRegularView();
    sources.get(state.toolCallId)?.setExpanded(ctx.ui.getToolsExpanded());
  };

  const clear = () => {
    pending = undefined;
    folding = false;
    ending = false;
    if (!active) return;
    restore(active);
    active = undefined;
    ctx.ui.setWidget(WidgetKey, undefined);
    tui.requestRender();
  };

  const mount = (requestId: string, toolCallId: string, source: ReviewSource) => {
    pending = undefined;
    if (active) restore(active);
    activeTranscript()?.closeRegularView();
    const state: ActiveReview = {
      requestId,
      toolCallId,
      view: new ReviewWindow(),
      visible: false,
      renderedEmpty: false,
      minimized: false,
      toolsExpanded: ctx.ui.getToolsExpanded(),
      label: describe(source, ctx.cwd),
    };
    active = state;
    // Review the whole preview, not Pi's shortened one.
    source.setExpanded(true);

    ctx.ui.setWidget(WidgetKey, (widgetTui, theme) => ({
      render(width: number): string[] {
        if (active !== state) return [];
        const current = sources.get(state.toolCallId);
        if (!current) {
          state.visible = false;
          return [];
        }
        try {
          const toolsExpanded = ctx.ui.getToolsExpanded();
          if (toolsExpanded !== state.toolsExpanded) {
            state.toolsExpanded = toolsExpanded;
            current.setExpanded(true);
          }
          const rows = renderReviewPanel(current, theme, width, widgetTui.terminal.rows, state);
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
    const source = sources.get(event.toolCallId);
    if (source) {
      mount(event.requestId, event.toolCallId, source);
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
    if (pending?.toolCallId === toolCallId) pending = undefined;
    if (active?.toolCallId === toolCallId) clear();
    sources.delete(toolCallId);
  });

  const input = ctx.ui.onTerminalInput((data) => {
    // Mouse reports and focus changes are not keys; leave them to the TUI.
    if (!active || isKeyRelease(data) || data.startsWith("\x1b[<") ||
        data === "\x1b[I" || data === "\x1b[O") return;
    if (typing) {
      folding = false;
      ending = false;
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
        if (!minimize) activeTranscript()?.closeRegularView();
        tui.requestRender();
        return { consume: true };
      }
    }
    if (matchesKey(data, "z")) {
      folding = true;
      return state.minimized ? { consume: true } : undefined;
    }
    // While the panel is open, j/k move it by a line, Ctrl+F/B by a page and gg/G to either
    // end; the dialog keeps the arrows and its letter keys. Minimized, j/k and gg/G move the
    // transcript instead. Fullscreen handles Ctrl+F/B before this listener; regular pages here.
    // The dialog is hidden then and gets no keys, so nothing is approved or refused out of
    // sight. Ctrl combinations still pass, so Ctrl+C keeps working.
    if (!state.visible) return;
    const ended = ending;
    ending = false;
    const key = parseKey(data);
    const top = ended && matchesKey(data, "g");
    const bottom = key === "G" || key === "shift+g";
    if (!top && matchesKey(data, "g")) {
      ending = true;
      return state.minimized ? { consume: true } : undefined;
    }
    if (state.minimized) {
      const transcript = activeTranscript();
      if (tui.mode === "regular" && transcript?.page(tui, data)) return { consume: true };
      if (parseKey(data)?.startsWith("ctrl+")) return;
      const down = matchesKey(data, "j");
      if (top || bottom || down || matchesKey(data, "k")) {
        const view = transcript?.openView(tui);
        if (top) view?.scrollToStart();
        else if (bottom) view?.scrollToEnd();
        else view?.scrollBy(down ? 1 : -1);
        if (view?.isFollowingEnd) transcript?.closeRegularView();
      }
      return { consume: true };
    }
    if (matchesKey(data, "ctrl+f")) state.view.page(1);
    else if (matchesKey(data, "ctrl+b")) state.view.page(-1);
    else if (matchesKey(data, "j")) state.view.move(1);
    else if (matchesKey(data, "k")) state.view.move(-1);
    else if (top) state.view.move(-Number.MAX_SAFE_INTEGER);
    else if (bottom) state.view.move(Number.MAX_SAFE_INTEGER);
    else return;
    tui.requestRender();
    return { consume: true };
  });

  return {
    register(toolCallId: string, source: ReviewSource) {
      sources.set(toolCallId, source);
      if (pending?.toolCallId === toolCallId) {
        mount(pending.requestId, toolCallId, source);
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
        // Minimized, the dialog steps aside for the transcript; zR brings it back. Never while
        // the panel draws nothing: its minimized bar is the only sign a prompt is waiting.
        return active?.minimized && !active.renderedEmpty && !typing ? [] : lines;
      };
      composer.render = watched;
      watching = true;
      return () => {
        if (composer.render === watched) composer.render = render;
        watching = false;
        typing = false;
      };
    },
    // The call whose prompt the panel shows, open or minimized, and its frame's look.
    focus(toolCallId: string): { created: boolean; hidden: boolean } | undefined {
      if (active?.toolCallId !== toolCallId || active.renderedEmpty) return undefined;
      return { created: active.label.created, hidden: active.minimized || active.view.scrollable };
    },
    isReviewing(toolCallId: string): boolean {
      return active?.toolCallId === toolCallId && !active.minimized && !active.renderedEmpty;
    },
    // While the panel is open, every pending edit and write call shrinks in the transcript.
    isOpen(): boolean {
      return !!active && !active.minimized && !active.renderedEmpty;
    },
    dispose() {
      input();
      finished();
      decision();
      show();
      clear();
      sources.clear();
    },
  };
}

export type FileReview = ReturnType<typeof attachFileReview>;
