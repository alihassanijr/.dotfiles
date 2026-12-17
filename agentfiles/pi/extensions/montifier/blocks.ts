import {
  AssistantMessageComponent, ToolExecutionComponent, UserMessageComponent, type Theme,
} from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, type Component, type TUI } from "@earendil-works/pi-tui";
import { codeBackground, paint } from "../../shared/review-panel/panel.ts";
import type { FileReview } from "./file-review.ts";

const FileTools = new Set(["read", "write", "edit"]);

// A native file tool row: its header in the tool title color (a long path wraps), then a blank
// spacer, then the preview. Undefined for a layout this doesn't recognize.
export function rowLayout(source: readonly string[], theme: Theme):
  { header: number; gap: number } | undefined {
  const title = theme.getFgAnsi("toolTitle");
  const header = source.findIndex((row) => row.includes(title));
  if (header < 0) return undefined;
  const gap = source.findIndex((row, index) =>
    index > header && !stripTerminalSequences(row).trim());
  return gap < 0 ? undefined : { header, gap };
}

function collapseHeader(source: readonly string[], theme: Theme): readonly string[] {
  const layout = rowLayout(source, theme);
  return layout ? source.slice(0, layout.gap + 1) : source;
}

function shade(source: readonly string[], tool: string | undefined, theme: Theme): readonly string[] {
  const bg = codeBackground(theme);
  if (tool) {
    // The native file tools separate the (possibly wrapped) path from the preview by a spacer.
    // Leave the header, the final padding row and the red error background alone.
    const layout = rowLayout(source, theme);
    if (!layout || layout.gap >= source.length - 2) return source;
    const { gap } = layout;
    const error = theme.getBgAnsi("toolErrorBg");
    return source.map((row, index) => index > gap && index < source.length - 1 &&
      !row.includes(error) ? paint(row, bg) : row);
  }

  // Pi draws paired, themed fences even while streaming. Literal backticks aren't delimiters.
  const fence = theme.getFgAnsi("mdCodeBlockBorder") + "```";
  let start = -1;
  let rows: string[] | undefined;
  for (let index = 0; index < source.length; index++) {
    if (!source[index].includes(fence)) continue;
    if (start < 0) {
      start = index;
      continue;
    }
    rows ??= source.slice();
    for (let line = start; line <= index; line++) rows[line] = paint(source[line], bg);
    start = -1;
  }
  return rows ?? source;
}

export function blockRenderer(item: Component, theme: Theme, _tui: TUI,
  reviews: FileReview): Component["render"] | undefined {
  let tool: string | undefined;
  let callId: string | undefined;
  if (item instanceof ToolExecutionComponent) {
    // Pi exposes the component but not a public tool name getter. Unknown layouts stay native.
    const name = Reflect.get(item, "toolName");
    if (typeof name !== "string" || !FileTools.has(name)) return;
    tool = name;
    if (tool === "edit" || tool === "write") {
      const id = Reflect.get(item, "toolCallId");
      if (typeof id === "string") callId = id;
    }
  } else if (!(item instanceof AssistantMessageComponent || item instanceof UserMessageComponent)) {
    return;
  }

  const native = item.render;
  if (callId && (tool === "edit" || tool === "write")) {
    reviews.register(callId, {
      tool,
      render: (width) => native.call(item, width),
    });
  }

  let cached: { source: readonly string[]; rows: readonly string[] } | undefined;
  return (width) => {
    const source = native.call(item, width);
    try {
      if (callId && reviews.isReviewing(callId)) return collapseHeader(source, theme);
      if (theme.name !== "monty") return source;
      if (cached?.source === source) return cached.rows;
      const rows = shade(source, tool, theme);
      cached = { source, rows };
      return rows;
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
      cached = { source, rows: source };
      return source;
    }
  };
}
