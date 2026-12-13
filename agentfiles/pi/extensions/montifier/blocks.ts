import {
  AssistantMessageComponent, ToolExecutionComponent, UserMessageComponent, type Theme,
} from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, type Component, type TUI } from "@earendil-works/pi-tui";
import { codeBackground, paint, reviewRows } from "../../shared/review-panel/panel.ts";
import type { ReviewWindow } from "../../shared/review-panel/navigation.ts";
import type { FileReview } from "./file-review.ts";

const FileTools = new Set(["read", "write", "edit"]);

function shade(source: readonly string[], tool: string | undefined, theme: Theme,
  width: number, height: number, view?: ReviewWindow): readonly string[] {
  const bg = codeBackground(theme);
  if (tool) {
    // The native file tools separate the (possibly wrapped) path from the preview by a spacer.
    // Leave the header, the final padding row and the red error background alone.
    const title = theme.getFgAnsi("toolTitle");
    const header = source.findIndex((row) => row.includes(title));
    if (header < 0) return source;
    const gap = source.findIndex((row, index) =>
      index > header && !stripTerminalSequences(row).trim());
    if (gap < 0 || gap >= source.length - 2) return source;
    const error = theme.getBgAnsi("toolErrorBg");
    if (view && !source[gap + 1].includes(error)) {
      // Keep Pi's computed preview, including fuzzy-match context and word-level highlights.
      // Once the prompt closes, the full native tool row is available in history again.
      const target = source.slice(header, gap).map((row) => stripTerminalSequences(row).trim());
      // Keep wrapped paths accessible and never discard a nonempty final row as padding.
      const start = target.length > 1 ? header : gap + 1;
      const end = stripTerminalSequences(source[source.length - 1]).trim() ? source.length : -1;
      const rows = reviewRows(theme, view, width, height, {
        title: tool === "edit" ? "PROPOSED EDIT" : "PROPOSED WRITE",
        target: target.join(" "),
        body: source.slice(start, end),
        hint: "PgUp/PgDn scroll",
      });
      if (rows.length) return rows;
    }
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

export function blockRenderer(item: Component, theme: Theme, tui: TUI,
  reviews: FileReview): Component["render"] | undefined {
  let tool: string | undefined;
  let callId: unknown;
  if (item instanceof ToolExecutionComponent) {
    // Pi exposes the component but not a public tool name getter. Unknown layouts stay native.
    const name = Reflect.get(item, "toolName");
    if (typeof name !== "string" || !FileTools.has(name)) return;
    tool = name;
    if (tool !== "read") callId = Reflect.get(item, "toolCallId");
  } else if (!(item instanceof AssistantMessageComponent || item instanceof UserMessageComponent)) {
    return;
  }
  const native = item.render;
  let cached: { source: readonly string[]; rows: readonly string[] } | undefined;
  return (width) => {
    const source = native.call(item, width);
    try {
      if (theme.name !== "monty") return source;
      // A live panel also depends on the terminal height and scroll keys, not just row identity.
      const view = callId ? reviews.current(callId) : undefined;
      if (view) return shade(source, tool, theme, width, tui.terminal.rows, view);
      if (cached?.source === source) return cached.rows;
      const rows = shade(source, tool, theme, width, 0);
      cached = { source, rows };
      return rows;
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
      cached = { source, rows: source };
      return source;
    }
  };
}
