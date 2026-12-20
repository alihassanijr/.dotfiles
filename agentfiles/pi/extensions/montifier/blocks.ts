import {
  AssistantMessageComponent, ToolExecutionComponent, UserMessageComponent, type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  Container, MouseRegion, Spacer, stripTerminalSequences, type Component, type TUI,
  type TuiMouseEvent, visibleWidth,
} from "@earendil-works/pi-tui";
import {
  codeBackground, diffTints, frame, frameColor, ink, paint, rejectedBackground, trimStyled,
} from "../../shared/review-panel/panel.ts";
import { extensionColor } from "../../shared/theme.ts";
import { diffRows } from "./diff.ts";
import type { FileReview } from "./file-review.ts";
import { showThinking } from "./vim/compat.ts";

// Only the renderer knows which rows a box occupies. Its fold action returns the header row
// relative to this chat component, or undefined for plain text and the gaps between boxes.
type Fold = (row: number, open: boolean) => number | undefined;
const Folds = new WeakMap<Component, Fold>();

export function foldBox(item: Component, row: number, open: boolean): number | undefined {
  return Folds.get(item)?.(row, open);
}

const FileTools = new Set(["read", "write", "edit"]);
// Pi marks each message as a prompt zone, so Pi can jump between messages. The box keeps them.
const ZoneStart = "\x1b]133;A\x07";
const ZoneEnd = "\x1b]133;B\x07\x1b]133;C\x07";
const ZoneMarkers = /^(?:\x1b\]133;[A-D]\x07)+/;

// A tool row: its header in the tool title color (a long path wraps), then the body. The header
// ends at `gap`: a blank spacer (the file tools) or the first output row, which a tool without
// its own renderer prints right below the call. `body` is the first body row. Undefined for a
// layout this doesn't recognize.
export function rowLayout(source: readonly string[], theme: Theme):
  { header: number; gap: number; body: number } | undefined {
  const title = theme.getFgAnsi("toolTitle");
  const output = theme.getFgAnsi("toolOutput");
  const header = source.findIndex((row) => row.includes(title));
  if (header < 0) return undefined;
  const gap = source.findIndex((row, index) => index > header &&
    (!stripTerminalSequences(row).trim() || row.includes(output)));
  if (gap < 0) return undefined;
  return { header, gap, body: stripTerminalSequences(source[gap]).trim() ? gap : gap + 1 };
}

function collapseHeader(source: readonly string[], theme: Theme): readonly string[] {
  const layout = rowLayout(source, theme);
  return layout ? source.slice(0, layout.body) : source;
}

// Pi starts every tool row with an empty spacer row. It stays outside the box, as the gap
// between tool calls.
function leadingSpacer(rows: readonly string[]): number {
  return rows.length > 0 && !stripTerminalSequences(rows[0]).trim() ? 1 : 0;
}

// Backgrounds, Pi's spacer left alone: a file tool's preview on the code background, everything
// else on the canvas, replacing Pi's pending, done or error color. A refused or failed call of
// any tool gets a faint red output instead; the reason that follows its last blank row stays on
// the canvas.
function shade(rows: readonly string[], theme: Theme, failed: boolean,
  code: boolean): readonly string[] {
  const base = "\x1b[49m";
  const spacer = leadingSpacer(rows);
  const layout = rowLayout(rows, theme);
  const last = rows.length - 1;
  const red = rejectedBackground(theme);
  if (!layout || layout.body >= last) {
    return rows.map((row, index) => index < spacer ? row : paint(row, failed ? red : base));
  }
  const { body } = layout;
  let end = last;
  if (failed) {
    const separator = rows.findLastIndex((row, index) =>
      index >= body && index < last && !stripTerminalSequences(row).trim());
    if (separator >= body) end = separator;
  }
  const output = failed ? red : code ? codeBackground(theme) : base;
  // A failed call's red covers the diff's line tints too.
  const keep = failed ? [] : diffTints(theme);
  return rows.map((row, index) => index < spacer ? row :
    index >= body && index < end ? paint(row, output, keep) : paint(row, base));
}

// Where a tool row's parts are: Pi's spacer, the header (its text goes into the box's top
// border), and the body inside the box, without blank padding above or below it.
function split(rows: readonly string[], theme: Theme):
  { spacer: number; header: number | undefined; title: string; body: number[] } {
  const spacer = leadingSpacer(rows);
  const layout = rowLayout(rows, theme);
  let start = spacer;
  let title = "";
  if (layout) {
    title = rows.slice(layout.header, layout.gap).map(trimStyled).filter(Boolean).join(" ");
    start = layout.body;
  } else {
    while (start < rows.length && !stripTerminalSequences(rows[start]).trim()) start++;
  }
  let end = rows.length;
  while (end > start && !stripTerminalSequences(rows[end - 1]).trim()) end--;
  const body: number[] = [];
  for (let index = start; index < end; index++) body.push(index);
  return { spacer, header: layout?.header, title, body };
}

// An edit's diff with syntax colors in place of Pi's plain one. The diff rows run from the blank
// row below the header to the next blank row; header, spacing and any result stay Pi's.
function highlightEdit(rows: readonly string[], item: ToolExecutionComponent, theme: Theme,
  file: string | undefined): readonly string[] {
  // Pi keeps the edit's computed diff on its private call component.
  const call = Reflect.get(item, "callRendererComponent") as { preview?: { diff?: unknown } } |
    undefined;
  const diff = call?.preview?.diff;
  const layout = rowLayout(rows, theme);
  if (typeof diff !== "string" || !layout) return rows;
  const start = layout.body;
  let end = rows.findIndex((row, index) => index >= start && !stripTerminalSequences(row).trim());
  if (end < 0) end = rows.length;
  if (end <= start) return rows;
  // Pi pads every row of the call alike; its header shows how much.
  const pad = Math.max(0, stripTerminalSequences(rows[layout.header]).search(/\S/));
  const body = diffRows(diff, file, theme, visibleWidth(rows[start]), pad);
  return body ? [...rows.slice(0, start), ...body, ...rows.slice(end)] : rows;
}

function shadeFences(source: readonly string[], theme: Theme): readonly string[] {
  const bg = codeBackground(theme);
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

// Every tool call in a box on its own background. File previews get the code background; the
// call under review takes the review frame's color.
function toolRenderer(item: ToolExecutionComponent, theme: Theme,
  reviews: FileReview): Component["render"] {
  // Pi exposes the component but not its tool name, call ID, arguments or result.
  const name = Reflect.get(item, "toolName");
  const tool = typeof name === "string" ? name : "";
  const id = Reflect.get(item, "toolCallId");
  const callId = (tool === "edit" || tool === "write") && typeof id === "string" ? id : undefined;
  const native = item.render;
  // Pi keeps the call arguments private. Its file tools accept `file_path` too.
  const filePath = () => {
    const args = Reflect.get(item, "args") as { path?: unknown; file_path?: unknown } | undefined;
    const file = args?.file_path ?? args?.path;
    return typeof file === "string" ? file : undefined;
  };
  const nativeRows = (width: number): readonly string[] => {
    const rows = native.call(item, width);
    return tool === "edit" ? highlightEdit(rows, item, theme, filePath()) : rows;
  };
  if (callId && (tool === "edit" || tool === "write")) {
    reviews.register(callId, {
      tool,
      render: nativeRows,
      setExpanded: (expanded) => item.setExpanded(expanded),
      path: filePath,
    });
  }
  // Only the result's error flag decides the look of a finished call.
  const failed = () =>
    (Reflect.get(item, "result") as { isError?: boolean } | undefined)?.isError === true;

  // Pi's normal unexpanded preview can still be many rows. A Vim fold hides it entirely,
  // but never changes the source rendered separately in the permission review panel.
  let collapsed = false;
  let header: number | undefined;
  Folds.set(item, (row, open) => {
    if (header === undefined || row < header) return undefined;
    collapsed = !open;
    if (open) item.setExpanded(true);
    return header;
  });

  // For each drawn row, the row of Pi's own rendering it shows, so clicks reach the right place.
  let rowMap: (number | undefined)[] | undefined;
  let cached: {
    source: readonly string[]; key: string; rows: readonly string[];
    map: (number | undefined)[] | undefined;
  } | undefined;
  const render = (width: number): readonly string[] => {
    const framed = theme.name === "monty" && width >= 12;
    const source = native.call(item, framed ? width - 2 : width);
    const reviewing = callId !== undefined && reviews.isReviewing(callId);
    // A file call with no result yet is still waiting or running. While the review panel is
    // open, all of them shrink, the one under review included.
    const folded = callId !== undefined && reviews.isOpen() &&
      Reflect.get(item, "result") === undefined;
    const focus = callId ? reviews.focus(callId) : undefined;
    const broken = failed();
    const key = [width, reviewing, folded, collapsed, focus?.created, focus?.hidden, broken].join(":");
    if (cached?.source === source && cached.key === key) {
      rowMap = cached.map;
      return cached.rows;
    }
    header = undefined;
    let rows: readonly string[] = source;
    let map: (number | undefined)[] | undefined;
    try {
      if (!framed) {
        rows = reviewing || folded ? collapseHeader(source, theme) :
          tool === "edit" ? highlightEdit(source, item, theme, filePath()) : source;
      } else {
        // Under review the panel shows the body; the box here keeps only its header, marked
        // minimized, as does every other shrunk call.
        const shrunk = reviewing || folded;
        const lit = tool === "edit" && !shrunk && !collapsed ?
          highlightEdit(source, item, theme, filePath()) : source;
        const shaded = shade(lit, theme, broken, FileTools.has(tool));
        const parts = split(shaded, theme);
        header = parts.spacer;
        const body = shrunk || collapsed ? [] : parts.body;
        const color = focus ? frameColor(theme, focus.created, focus.hidden) : undefined;
        const border = color ?? (broken ?
          extensionColor(theme, "montifier.tool.failedBorder", "error") :
          extensionColor(theme, "montifier.tool.border", "borderMuted"));
        const title = color && parts.title ? ink(parts.title, color, theme) : parts.title;
        const spacerRows = shaded.slice(0, parts.spacer);
        rows = [...spacerRows, ...frame(theme, {
          width, border, bold: focus?.hidden ?? false, title: title || (collapsed ? tool : undefined),
          footer: shrunk ? theme.style("minimized", { fg: border }) : undefined,
          rows: collapsed && !shrunk ? [theme.fg("muted", " folded · zR open")] :
            body.map((index) => shaded[index]),
        })];
        map = [...spacerRows.map((_, index) => index), parts.header, ...body, undefined];
      }
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
      rows = source;
      map = undefined;
    }
    cached = { source, key, rows, map };
    rowMap = map;
    return rows;
  };

  // The box moves Pi's rows: its header into the top border, its body one column right.
  const mouse = item.handleMouse.bind(item);
  item.handleMouse = (event: TuiMouseEvent) => {
    if (item.render !== render || !rowMap) return mouse(event);
    const y = rowMap[event.y];
    if (y === undefined || event.x < 1 || event.x >= event.width - 1) return undefined;
    return mouse({ ...event, x: event.x - 1, y, width: event.width - 2 });
  };
  return render;
}

// Text without italics. Under tmux, italics can show as a highlight behind the text. Color
// parameters (38, 48, 58 and theirs) stay intact.
function withoutItalics(line: string): string {
  return line.replace(/\x1b\[([0-9;]*)m/g, (_code, params: string) => {
    const parts = params.split(";");
    const kept: string[] = [];
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];
      if (part === "38" || part === "48" || part === "58") {
        const count = parts[index + 1] === "2" ? 4 : parts[index + 1] === "5" ? 2 : 0;
        kept.push(...parts.slice(index, index + 1 + count));
        index += count;
      } else if (part !== "3" && part !== "23") {
        kept.push(part);
      }
    }
    return kept.length ? `\x1b[${kept.join(";")}m` : "";
  });
}

// A message's rows for its box: no zone markers, no blank padding above or below, no background
// of Pi's own, code blocks on the code background. `start` is the first row kept.
function messageRows(rows: readonly string[], theme: Theme): { rows: readonly string[]; start: number } {
  let start = 0;
  let end = rows.length;
  while (start < end && !stripTerminalSequences(rows[start]).trim()) start++;
  while (end > start && !stripTerminalSequences(rows[end - 1]).trim()) end--;
  const bare = rows.slice(start, end).map((row) => paint(row.replace(ZoneMarkers, ""), "\x1b[49m"));
  return { rows: shadeFences(bare, theme), start };
}

// The user's message in a box on the canvas with its own border color.
function userRenderer(item: UserMessageComponent, theme: Theme): Component["render"] {
  const native = item.render;
  let cached: { source: readonly string[]; width: number; rows: readonly string[] } | undefined;
  return (width) => {
    if (theme.name !== "monty" || width < 12) return native.call(item, width);
    const source = native.call(item, width - 2);
    if (cached?.source === source && cached.width === width) return cached.rows;
    let rows: readonly string[] = source;
    try {
      const border = extensionColor(theme, "montifier.user.border", "text");
      const boxed = frame(theme, { width, border, rows: messageRows(source, theme).rows });
      boxed[0] = ZoneStart + boxed[0];
      boxed[boxed.length - 1] = ZoneEnd + boxed[boxed.length - 1];
      rows = boxed;
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
    }
    cached = { source, width, rows };
    return rows;
  };
}

// An agent message: each thinking run in a box titled Thinking, each answer between a rule above
// and below, without a title or side borders, so copied lines carry no border. All on the
// canvas. Pi's spacers stay between them as gaps.
function assistantRenderer(item: AssistantMessageComponent, theme: Theme): Component["render"] {
  const native = item.render;
  interface Block {
    child: Component; top: number; height: number; boxed: boolean; sides: boolean; start: number;
  }
  let layout: Block[] = [];
  Folds.set(item, (row, open) => {
    const runs = layout.filter((block) => block.child instanceof MouseRegion);
    const run = runs.findIndex((block) => row >= block.top && row < block.top + block.height);
    if (run < 0 || !showThinking(item, run, open)) return undefined;
    cached = undefined;
    return runs[run].top;
  });
  let cached: {
    width: number; parts: (readonly string[])[]; rows: readonly string[]; layout: Block[];
  } | undefined;
  const render = (width: number): readonly string[] => {
    // Pi keeps the message's blocks in a private container.
    const content = Reflect.get(item, "contentContainer");
    if (theme.name !== "monty" || width < 12 || !(content instanceof Container)) {
      layout = [];
      return native.call(item, width);
    }
    const children = content.children;
    // Only thinking runs have side borders; answers and spacers get the full width.
    const parts = children.map((child) =>
      child.render(child instanceof MouseRegion ? width - 2 : width));
    if (cached?.width === width && cached.parts.length === parts.length &&
        cached.parts.every((part, index) => part === parts[index])) {
      layout = cached.layout;
      return cached.rows;
    }
    const rows: string[] = [];
    const blocks: Block[] = [];
    try {
      children.forEach((child, index) => {
        const part = parts[index];
        const top = rows.length;
        if (child instanceof Spacer || !part.length) {
          rows.push(...part);
          blocks.push({ child, top, height: part.length, boxed: false, sides: false, start: 0 });
          return;
        }
        const thinking = child instanceof MouseRegion;
        const border = extensionColor(theme,
          thinking ? "montifier.thinking.border" : "montifier.assistant.border", "customMessageLabel");
        const title = thinking ? theme.style("Thinking", { fg: border, bold: true }) : undefined;
        const body = messageRows(thinking ? part.map(withoutItalics) : part, theme);
        const boxed = frame(theme, { width, border, title, rows: body.rows, sides: thinking });
        rows.push(...boxed);
        blocks.push({
          child, top, height: boxed.length, boxed: true, sides: thinking, start: body.start,
        });
      });
      if (rows.length && !Reflect.get(item, "hasToolCalls")) {
        rows[0] = ZoneStart + rows[0];
        rows[rows.length - 1] = ZoneEnd + rows[rows.length - 1];
      }
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
      layout = [];
      return native.call(item, width);
    }
    cached = { width, parts, rows, layout: blocks };
    layout = blocks;
    return rows;
  };

  // Clicks, such as the one that shows or hides a thinking run, reach the block they land on.
  const mouse = item.handleMouse?.bind(item);
  item.handleMouse = (event: TuiMouseEvent) => {
    if (item.render !== render || !layout.length) return mouse?.(event);
    const block = layout.find(({ top, height }) => event.y >= top && event.y < top + height);
    if (!block?.child.handleMouse) return undefined;
    if (!block.boxed) return block.child.handleMouse({ ...event, y: event.y - block.top });
    const y = event.y - block.top - 1;
    const inset = block.sides ? 1 : 0;
    if (y < 0 || y >= block.height - 2 || event.x < inset || event.x >= event.width - inset) {
      return undefined;
    }
    return block.child.handleMouse({ ...event, x: event.x - inset, y: y + block.start,
      width: event.width - 2 * inset });
  };
  return render;
}

export function blockRenderer(item: Component, theme: Theme, tui: TUI,
  reviews: FileReview): Component["render"] | undefined {
  if (item instanceof ToolExecutionComponent) return toolRenderer(item, theme, reviews);
  if (item instanceof AssistantMessageComponent) return assistantRenderer(item, theme);
  // Regular mode keeps its compact rail for the user's messages (prompts.ts).
  if (item instanceof UserMessageComponent && tui.mode !== "regular") {
    return userRenderer(item, theme);
  }
  if (!(item instanceof UserMessageComponent)) return;
  const native = item.render;
  let cached: { source: readonly string[]; rows: readonly string[] } | undefined;
  return (width) => {
    const source = native.call(item, width);
    try {
      if (theme.name !== "monty") return source;
      if (cached?.source === source) return cached.rows;
      const rows = shadeFences(source, theme);
      cached = { source, rows };
      return rows;
    } catch {
      // A styling failure must not take down Pi or repeat on every unchanged frame.
      cached = { source, rows: source };
      return source;
    }
  };
}
