import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  backgroundAnsi, type Color, foregroundAnsi, sliceByColumn, stripTerminalSequences,
  truncateToWidth, visibleWidth,
} from "@earendil-works/pi-tui";
import { extensionColor } from "../theme.ts";
import type { ReviewWindow } from "./navigation.ts";

// Pi 1.10 has foreground tokens for code and diffs but no block background token.
const PromptMarkers = /^(?:\x1b\]133;[ABC]\x07)+/;

export function codeBackground(theme: Theme): string {
  return backgroundAnsi(extensionColor(theme, "montifier.code.bg", "customMessageBg"),
    theme.getColorMode());
}

// Behind the preview of a change that was refused or failed.
export function rejectedBackground(theme: Theme): string {
  return backgroundAnsi(extensionColor(theme, "montifier.code.rejectedBg", "toolErrorBg"),
    theme.getColorMode());
}

// Behind added and removed lines of a syntax-colored diff. Painting a row over keeps these.
export function diffTints(theme: Theme): readonly [added: string, removed: string] {
  const mode = theme.getColorMode();
  return [
    backgroundAnsi(extensionColor(theme, "montifier.diff.addedBg", "toolSuccessBg"), mode),
    backgroundAnsi(extensionColor(theme, "montifier.diff.removedBg", "toolErrorBg"), mode),
  ];
}

// The review frame: orange for changes, green for new files. Faint when every line is shown,
// bright while part of the preview is out of view.
export function frameColor(theme: Theme, created: boolean, hidden: boolean): Color {
  return created ?
    extensionColor(theme, `montifier.review.newFileFrame${hidden ? "More" : ""}`, "success") :
    extensionColor(theme, `montifier.review.frame${hidden ? "More" : ""}`, "warning");
}

// Pi 1.10's isImageLine is internal. Kitty and iTerm2 images can follow cursor movement.
function isImageLine(line: string): boolean {
  return line.includes("\x1b_G") || line.includes("\x1b]1337;File=");
}

// Recolor a line's text in one color, bold, keeping its backgrounds.
export function ink(line: string, color: Color, theme: Theme): string {
  if (isImageLine(line)) return line;
  const fg = foregroundAnsi(color, theme.getColorMode()) + "\x1b[1m";
  const text = line.replace(/\x1b\[(?:38;[0-9;]+|39|22)m/g, "");
  return fg + text.replace(/\x1b\[0?m/g, `$&${fg}`) + "\x1b[39;22m";
}

// Paint after wrapping, so blank lines and right padding get the same background as the code.
// Keep OSC prompt markers at column zero, syntax colors and inverse word-level diff highlights,
// and the backgrounds listed in `keep`.
export function paint(line: string, bg: string, keep: readonly string[] = []): string {
  if (isImageLine(line)) return line;
  const markers = PromptMarkers.exec(line)?.[0] ?? "";
  const text = line.slice(markers.length).replace(/\x1b\[(?:48;[0-9;]+|49)m/g,
    (code) => keep.includes(code) ? code : "");
  return markers + bg + text.replace(/\x1b\[0?m/g, `$&${bg}`) + "\x1b[49m";
}

// Paths may contain terminal controls even when the proposed Markdown does not.
function plain(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\t/g, "    ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "�");
}

// Keep the end of a path that doesn't fit: the file name matters most.
export function clipLeft(text: string, cells: number): string {
  const width = visibleWidth(text);
  if (width <= cells) return text;
  if (cells < 2) return "";
  return "…" + sliceByColumn(text, width - cells + 1, cells - 1, true);
}

// A rendered row without its surrounding blanks and backgrounds, keeping its text styling.
export function trimStyled(row: string): string {
  const text = stripTerminalSequences(row);
  const trimmed = text.trim();
  if (!trimmed) return "";
  const start = visibleWidth(text.slice(0, text.length - text.trimStart().length));
  return sliceByColumn(row, start, visibleWidth(trimmed), true)
    .replace(/\x1b\[(?:48;[0-9;]+|49)m/g, "");
}

interface Frame {
  width: number;
  border: Color;
  bold?: boolean;
  // Styled labels set into the top and bottom border.
  title?: string;
  footer?: string;
  // Rows inside the side borders, at most width - 2 cells each, painted by `paint` if at all.
  // Without side borders, at most width cells.
  rows: readonly string[];
  // False draws the top and bottom border only, so lines copied from the box carry no border.
  sides?: boolean;
}

// The background a row was painted with, if any: `paint` puts it first.
const LeadingBackground = /^\x1b\[48;[0-9;]+m/;

// The one box Montifier draws: rounded corners, side borders, labels set into the top and
// bottom border, all on the canvas. A row painted with a background lends it to the border cells
// beside it, so no canvas shows between the border and a code block. A box with nothing inside
// shows its title inside instead. Without sides, the box is two plain rules above and below.
export function frame(theme: Theme,
  { width, border, bold = false, title, footer, rows, sides = true }: Frame): string[] {
  const inner = Math.max(0, sides ? width - 2 : width);
  const edge = (text: string) => theme.style(text, { fg: border, bold });
  let label = title;
  let body = rows;
  if (!rows.length && title) {
    body = [truncateToWidth(` ${title}`, inner)];
    label = undefined;
  }
  const rule = (left: string, text: string | undefined, right: string) => {
    const fitted = text ? truncateToWidth(text, Math.max(0, inner - 4)) : "";
    const used = fitted ? visibleWidth(fitted) + 3 : 0;
    return edge(left) + (fitted ? `${edge("─ ")}${fitted}${edge(" ")}` : "") +
      edge("─".repeat(Math.max(0, inner - used))) + edge(right);
  };
  return [
    rule(sides ? "╭" : "", label, sides ? "╮" : ""),
    ...body.map((row) => {
      const bg = LeadingBackground.exec(row)?.[0];
      const side = !sides ? "" : bg ? paint(edge("│"), bg) : edge("│");
      const missing = Math.max(0, inner - visibleWidth(row));
      const pad = !missing ? "" : bg ? paint(" ".repeat(missing), bg) : " ".repeat(missing);
      return side + row + pad + side;
    }),
    rule(sides ? "╰" : "", footer, sides ? "╯" : ""),
  ];
}

interface Panel {
  // What happens to the file, e.g. `[edit]` or `[new file]`.
  title: string;
  // The file's path, shown after the title.
  target: string;
  // A new file gets a green frame instead of the orange one.
  created?: boolean;
  body: readonly string[];
  hint: string;
  // Shown on the position rule even when the body fits, unlike `hint`.
  note?: string;
  // One line in a box of its own; the scroll position survives for the restore.
  minimized?: boolean;
}

// The review panel in the same box as a tool call: title and path in the top border, the
// position in the bottom one. Body rows are at most width - 2 cells. Measure on every render: a
// pane can change height without changing width.
export function reviewRows(theme: Theme, view: ReviewWindow, width: number, height: number,
  { title, target, created = false, body, hint, note, minimized = false }: Panel): string[] {
  // The top and bottom border.
  const fixed = 2;
  if (!minimized) {
    view.resize(width, height, body.length, fixed);
    if (!view.visible) return [];
  }
  const bg = backgroundAnsi(extensionColor(theme, "montifier.review.bg", "customMessageBg"),
    theme.getColorMode());
  // A faint frame when every row is shown; a bright, bold one while part of the body is out of
  // view, scrolled or minimized.
  const hidden = minimized || view.scrollable;
  const accent = frameColor(theme, created, hidden);
  const text = extensionColor(theme, "montifier.review.text", "text");
  const tint = (label: string) => theme.style(label, { fg: accent, bold: hidden });
  const inner = Math.max(0, width - 2);
  const path = clipLeft(plain(target).replaceAll("\n", " "), inner - visibleWidth(title) - 5);
  const label = theme.style(title, { fg: accent, bold: true }) +
    (path ? ` ${theme.style(path, { fg: text })}` : "");
  const noted = note ? ` · ${note}` : "";
  const box = { width, border: accent, bold: hidden, title: label };
  if (minimized) {
    const message = truncateToWidth(tint(` outstanding change hidden${noted}`), inner);
    return frame(theme, { width, border: accent, bold: hidden, rows: [message] });
  }

  const end = view.top + view.visible;
  const position = view.scrollable ? `lines ${view.top + 1}–${end} of ${body.length} · ${hint}` :
    `all ${body.length} lines`;
  const rows = body.slice(view.top, end).map((line) => {
    const fitted = truncateToWidth(line, inner);
    return paint(fitted + " ".repeat(Math.max(0, inner - visibleWidth(fitted))), bg,
      diffTints(theme));
  });
  return frame(theme, { ...box, footer: tint(`${position}${noted}`), rows });
}
