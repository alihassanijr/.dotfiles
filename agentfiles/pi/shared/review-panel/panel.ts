import type { Theme } from "@earendil-works/pi-coding-agent";
import { backgroundAnsi, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { extensionColor } from "../theme.ts";
import type { ReviewWindow } from "./navigation.ts";

// Pi 1.10 has foreground tokens for code and diffs but no block background token.
const PromptMarkers = /^(?:\x1b\]133;[ABC]\x07)+/;

export function codeBackground(theme: Theme): string {
  return backgroundAnsi(extensionColor(theme, "code.bg", "customMessageBg"), theme.getColorMode());
}

// Pi 1.10's isImageLine is internal. Kitty and iTerm2 images can follow cursor movement.
function isImageLine(line: string): boolean {
  return line.includes("\x1b_G") || line.includes("\x1b]1337;File=");
}

// Paint after wrapping, so blank lines and right padding get the same background as the code.
// Keep OSC prompt markers at column zero, syntax colors and inverse word-level diff highlights.
export function paint(line: string, bg: string): string {
  if (isImageLine(line)) return line;
  const markers = PromptMarkers.exec(line)?.[0] ?? "";
  const text = line.slice(markers.length).replace(/\x1b\[(?:48;[0-9;]+|49)m/g, "");
  return markers + bg + text.replace(/\x1b\[0?m/g, `$&${bg}`) + "\x1b[49m";
}

// Paths may contain terminal controls even when the proposed Markdown does not.
function plain(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\t/g, "    ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "�");
}

interface Panel {
  title: string;
  target: string;
  body: readonly string[];
  hint: string;
  // Shown on the position rule even when the body fits, unlike `hint`.
  note?: string;
  // Keep the title, target and rule only; the scroll position survives for the restore.
  minimized?: boolean;
}

// A full-width inline band. Callers supply wrapped rows, not a single clipped text blob.
// Measure on every render: a pane can change height without changing width.
export function reviewRows(theme: Theme, view: ReviewWindow, width: number, height: number,
  { title, target, body, hint, note, minimized = false }: Panel): string[] {
  // Title, target and position rule.
  const fixed = 3;
  if (!minimized) {
    view.resize(width, height, body.length, fixed);
    if (!view.visible) return [];
  }
  const bg = backgroundAnsi(extensionColor(theme, "review.bg", "customMessageBg"), theme.getColorMode());
  // A faint frame when every row is shown; a bright, bold one while part of the body is out of
  // view, scrolled or minimized.
  const hidden = minimized || view.scrollable;
  const accent = hidden ? extensionColor(theme, "review.more", "warning") :
    extensionColor(theme, "review.accent", "warning");
  const bandBg = extensionColor(theme, "review.bandBg", "customMessageBg");
  const ink = extensionColor(theme, "review.text", "text");
  const tint = (text: string) => theme.style(text, { fg: accent, bold: hidden });
  const fill = (text: string, pad = " ") => {
    const line = truncateToWidth(text, width);
    return line + pad.repeat(Math.max(0, width - visibleWidth(line)));
  };
  const band = (text: string) => theme.style(fill(text), { bg: bandBg });
  const heading = [
    tint(fill(`━━ ${theme.bold(title)} `, "━")),
    band(tint("▎ ") + theme.style(plain(target).replaceAll("\n", " "), { fg: ink })),
  ];
  const noted = note ? ` · ${note}` : "";
  if (minimized) return [...heading, tint(fill(`── ${body.length} lines hidden${noted} `, "─"))];

  const end = view.top + view.visible;
  const position = view.scrollable ? `lines ${view.top + 1}–${end} of ${body.length} · ${hint}` :
    `all ${body.length} lines`;
  return [
    ...heading,
    ...body.slice(view.top, end).map((line) => paint(fill(line), bg)),
    tint(fill(`── ${position}${noted} `, "─")),
  ];
}
