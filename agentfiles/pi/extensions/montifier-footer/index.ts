// One-line footer for pi, in place of the built-in three lines.
//
//   MODE > MCP > memory >      < session name >      < directory < branch < model < thinking < context
//
// Left: the texts extensions set with ctx.ui.setStatus(), the permission mode first.
// Middle: the session name, if set (/name), centred in the gap between the two sides.
// Right: where the session runs and what it runs on. No token counts, no cost.
// A line too narrow for both sides drops the session name, then parts of the right side, the
// directory first.

import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { type Color, replaceControlCharacters, sliceByColumn, stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

type Paint = (color: "dim" | "accent" | "warning" | "error", text: string) => string;
type ContextPart = { label: string; meter: string };

// The status shown first when an extension sets it (paranoia-blues: the permission mode).
const LeadStatus = "perm";
const RightArrow = "";
const LeftArrow = "";
const SeamWidth = visibleWidth(RightArrow);
type Tone = keyof Theme["colors"];
type Segment = { face: string; background: Color };
const MinGap = 2;
const EdgePadding = 2;
const MaxPathCells = 40;
const MaxBranchCells = 24;
const MaxSessionCells = 32;
const MeterCells = 10;
const PartialCell = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
// Context use, in percent, at which the meter turns amber and then red.
const ContextWarning = 70;
const ContextError = 90;

function shortDirectory(directory: string): string {
  const fromHome = path.relative(os.homedir(), directory);
  if (fromHome === "") return "~";
  if (fromHome.startsWith("..") || path.isAbsolute(fromHome)) return directory;
  return `~${path.sep}${fromHome}`;
}

// Keep the identifying tail and never split a wide character at the clipping boundary.
function clipLeft(label: string, cells: number): string {
  const text = replaceControlCharacters(stripTerminalSequences(label));
  const width = visibleWidth(text);
  if (width <= cells) return text;
  const tail = cells - 1;
  return "…" + sliceByColumn(text, width - tail, tail, true);
}

function formatWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1000)}k`;
}

// Mode and pending reviews come before ancillary status, especially on small panes.
function statusParts(statuses: ReadonlyMap<string, string>, theme: Theme): Segment[] {
  const rank = (key: string) => key === LeadStatus ? 0 : key === "permission-focus" ? 1 : 2;
  const keys = [...statuses.keys()].sort((first, second) => rank(first) - rank(second) || first.localeCompare(second));
  const otherPapers: Tone[] = ["border", "toolTitle", "customMessageLabel"];
  let other = 0;
  return keys.map((key) => {
    const text = stripTerminalSequences(statuses.get(key) ?? "").replace(/\s+/g, " ").trim();
    switch (key) {
      case LeadStatus: {
        const paper = text === "MANUAL" ? "success" : text === "AUTO-EDIT" ? "customMessageLabel" : "error";
        return segment(theme, text, paper, "toolPendingBg", true);
      }
      case "permission-focus": return segment(theme, text, "warning", "toolPendingBg", true);
      case "mcp": return segment(theme, text.replace("🔌 MCP:", "◇ MCP:"), "borderMuted", "text");
      case "memory": return memorySegment(theme, text);
      default: return segment(theme, text, otherPapers[other++ % otherPapers.length]!, "toolPendingBg");
    }
  });
}

// The memory extension writes a project pinned to this directory as `*name*`: show it in bold.
function memorySegment(theme: Theme, text: string): Segment {
  const background = theme.colors.thinkingText;
  const face = ` ▤ ${text} `.split(/\*([^*]+)\*/).map((part, index) =>
    theme.style(part, { fg: theme.colors.toolPendingBg, bg: background, bold: index % 2 === 1 }))
    .join("");
  return { background, face };
}

function segment(theme: Theme, text: string, paper: Tone, ink: Tone, bold = false): Segment {
  const background = theme.colors[paper];
  return { background, face: theme.style(` ${text} `, { fg: theme.colors[ink], bg: background, bold }) };
}

// Each group meets a central background segment, so its width budget includes one seam per field.
function groupWidth(parts: Segment[]): number {
  return parts.reduce((width, part) => width + visibleWidth(part.face) + SeamWidth, 0);
}

function powerline(theme: Theme, parts: Segment[], rightStart = parts.length): string {
  return parts.map((part, index) => {
    const previous = parts[index - 1];
    if (!previous) return part.face;
    // A left-pointing tip belongs to the block on its right; swap the colors as well as the glyph.
    const seam = index >= rightStart
      ? theme.style(LeftArrow, { fg: part.background, bg: previous.background })
      : theme.style(RightArrow, { fg: previous.background, bg: part.background });
    return seam + part.face;
  }).join("");
}

function contextPart(ctx: ExtensionContext, paint: Paint): ContextPart | undefined {
  const usage = ctx.getContextUsage();
  const limit = usage?.contextWindow ?? ctx.model?.contextWindow;
  if (!limit) return undefined;
  const window = formatWindow(limit);
  if (usage?.percent == null) return { label: paint("dim", `? of ${window}`), meter: "" };

  const percent = Math.round(usage.percent);
  const color = percent >= ContextError ? "error" : percent >= ContextWarning ? "warning" : "accent";
  const units = Math.round(Math.max(0, Math.min(100, usage.percent)) * MeterCells * 8 / 100);
  const fill = "█".repeat(Math.floor(units / 8)) + PartialCell[units % 8];
  const meter = paint(color, fill) + paint("dim", "·".repeat(MeterCells - fill.length));
  return { label: paint(color, `${percent}% of ${window}`), meter };
}

// The right side uses the dark-to-light red ramp from the personal Monty tmux theme.
function sessionParts(ctx: ExtensionContext, branch: string | null, theme: Theme): Segment[] {
  const parts: Segment[] = [];
  if (branch) parts.push(segment(theme, ` ${clipLeft(branch, MaxBranchCells)}`, "thinkingXhigh", "text"));
  parts.push(segment(theme, ctx.model?.id ?? "no-model", "mdHeading", "toolPendingBg"));
  if (ctx.model?.reasoning && ctx.thinkingLevel) {
    parts.push(segment(theme, ctx.thinkingLevel === "off" ? "thinking off" : ctx.thinkingLevel,
      "searchMatchText", "toolPendingBg"));
  }
  return parts;
}

// The gap between the two sides, with the session name as a pointed block centred on the line
// when it fits with room to spare on both sides.
function middleBand(theme: Theme, name: string | undefined, gap: number, leftWidth: number,
  innerWidth: number): Segment {
  const background = theme.colors.customMessageBg;
  const fill = (cells: number) => theme.bg("customMessageBg", " ".repeat(cells));
  const label = name ?
    truncateToWidth(replaceControlCharacters(stripTerminalSequences(name)).trim(), MaxSessionCells) : "";
  const blockWidth = visibleWidth(label) + 2 + 2 * SeamWidth;
  if (!label || blockWidth + 2 * MinGap > gap) return { background, face: fill(gap) };
  const centred = Math.floor((innerWidth - blockWidth) / 2) - leftWidth;
  const before = Math.max(MinGap, Math.min(gap - blockWidth - MinGap, centred));
  const paper = theme.colors.accent;
  const block = theme.style(LeftArrow, { fg: paper, bg: background }) +
    theme.style(` ${label} `, { fg: theme.colors.toolPendingBg, bg: paper }) +
    theme.style(RightArrow, { fg: paper, bg: background });
  return { background, face: fill(before) + block + fill(gap - before - blockWidth) };
}

/** Replaces pi's footer with one line: extension statuses left, session facts right. */
export default function footer(pi: ExtensionAPI): void {
  let repaint: (() => void) | undefined;
  pi.on("session_info_changed", () => repaint?.());

  // Set again at every session start: the context of the session before is no longer valid.
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;

    ctx.ui.setFooter((tui, theme, footerData) => {
      const paint: Paint = (color, text) => theme.fg(color, text);
      const contextChip = (text: string) => segment(theme, text, "selectedBg", "text");
      const stopWatching = footerData.onBranchChange(() => tui.requestRender());
      const ownRepaint = () => tui.requestRender();
      repaint = ownRepaint;

      return {
        dispose() {
          stopWatching();
          if (repaint === ownRepaint) repaint = undefined;
        },
        invalidate() {},
        render(width: number): string[] {
          const statuses = footerData.getExtensionStatuses();
          const left = statusParts(statuses, theme);
          const leftWidth = groupWidth(left);
          const inset = Math.min(EdgePadding, Math.max(0, Math.floor((width - 1) / 2)));
          const pad = " ".repeat(inset);
          const innerWidth = width - 2 * inset;
          const rightBudget = innerWidth - leftWidth - (left.length ? MinGap : 0);
          const right = sessionParts(ctx, footerData.getGitBranch(), theme);
          const context = contextPart(ctx, paint);
          if (context) right.push(contextChip(context.meter ? `${context.meter} ${context.label}` : context.label));
          // Reserve the other fields first. If even a short tail won't fit, omit the path.
          const pathCells = Math.min(MaxPathCells, rightBudget - groupWidth(right) - SeamWidth - 2);
          if (pathCells >= 3) {
            const directory = shortDirectory(ctx.sessionManager.getCwd());
            right.unshift(segment(theme, clipLeft(directory, pathCells), "borderAccent", "searchMatchText"));
          }
          while (right.length > 1 && groupWidth(right) > rightBudget) right.shift();
          // On narrow terminals drop the graphic before the number; never hide a pending review for it.
          if (context && groupWidth(right) > rightBudget) right[0] = contextChip(context.label);
          if (groupWidth(right) > rightBudget) right.length = 0;
          const gap = innerWidth - leftWidth - groupWidth(right);
          if (gap < 0) {
            const pending = statuses.get("permission-focus");
            const priority = pending ? segment(theme, pending, "warning", "toolPendingBg", true).face : powerline(theme, left);
            return [pad + truncateToWidth(priority, innerWidth) + pad];
          }
          const band = middleBand(theme, pi.getSessionName(), gap, leftWidth, innerWidth);
          return [pad + powerline(theme, [...left, band, ...right], left.length + 1) + pad];
        },
      };
    });
  });
}
