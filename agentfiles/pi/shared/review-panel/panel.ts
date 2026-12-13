import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  backgroundAnsi, sliceByColumn, truncateToWidth, visibleWidth, wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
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
export function plain(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\t/g, "    ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "�");
}

export function wrapReview(text: string, width: number): string[] {
  return text.split("\n").flatMap((line) => line ? wrapTextWithAnsi(line, width) : [""]);
}

interface Panel {
  title: string;
  target: string;
  locations?: readonly { label: string; path: string }[];
  body: readonly string[];
  hint: string;
  controls?: string[];
}

// A full-width inline band. Callers supply wrapped rows, not a single clipped text blob.
// Measure on every render: a pane can change height without changing width.
export function reviewRows(theme: Theme, view: ReviewWindow, width: number, height: number,
  { title, target, locations = [], body, hint, controls = [] }: Panel): string[] {
  const fixed = 3 + controls.length;
  // Collapse optional path rows before sacrificing the controls or the last body row.
  const paths = locations.slice(0, Math.max(0, Math.floor(height / 2) - fixed - 1));
  view.resize(width, height, body.length, fixed + paths.length);
  if (!view.visible) return [];
  const bg = backgroundAnsi(extensionColor(theme, "review.bg", "customMessageBg"), theme.getColorMode());
  const accent = extensionColor(theme, "review.accent", "warning");
  const bandBg = extensionColor(theme, "review.bandBg", "customMessageBg");
  const ink = extensionColor(theme, "review.text", "text");
  const tint = (text: string) => theme.style(text, { fg: accent });
  const fill = (text: string, pad = " ") => {
    const line = truncateToWidth(text, width);
    return line + pad.repeat(Math.max(0, width - visibleWidth(line)));
  };
  const band = (text: string) => theme.style(fill(text), { bg: bandBg });
  const location = ({ label, path }: { label: string; path: string }) => {
    const prefix = `  ${label}: `;
    const value = plain(path).replaceAll("\n", " ");
    const cells = visibleWidth(value);
    const tail = width - visibleWidth(prefix) - 1;
    const shown = cells > tail + 1 ? "…" + sliceByColumn(value, cells - tail, tail, true) : value;
    return band(tint(prefix) + theme.style(shown, { fg: ink }));
  };
  const end = view.top + view.visible;
  const count = `${view.top + 1}–${end}/${body.length}`;
  return [
    tint(fill(`━━ ${theme.bold(title)} `, "━")),
    band(tint("▎ ") + theme.style(target, { fg: ink })),
    ...paths.map(location),
    ...body.slice(view.top, end).map((line) => paint(fill(line), bg)),
    tint(fill(`── ${count} ${view.scrollable ? `· ${hint} ` : ""}`, "─")),
    ...controls.map(band),
  ];
}
