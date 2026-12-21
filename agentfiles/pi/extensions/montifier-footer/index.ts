// One-line footer for pi, in place of the built-in three lines.
//
//   MODE > session name > pending reviews >      ━━━< ★ >━━━      < model < thinking < context
//
// Left: permission mode, session name (/name) and other extension statuses.
// Middle: a star on a navy band. Right: model and context, no cost.
// Narrow panes shorten the session name first. Workspace details live in montifier-panel,
// even when the panel is not currently visible.

import {
  DEFAULT_COMPACTION_SETTINGS, type ExtensionAPI, type ExtensionContext, type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  type Color, mixColors, replaceControlCharacters, stripTerminalSequences, truncateToWidth,
  type TUI, visibleWidth,
} from "@earendil-works/pi-tui";
import { extensionColor } from "../../shared/theme.ts";
import { contextMeter } from "./meter.ts";

// Only the footer factory receives Pi's branch and extension statuses. The panel mounts on
// the same TUI and reads these fields after the footer renders, without taking over the footer.
export interface FooterView {
  tui: TUI;
  theme: Theme;
  cwd: string;
  branch: string | null;
  mcp?: string;
  usage?: ReturnType<ExtensionContext["getContextUsage"]>;
}

// The status shown first when an extension sets it (paranoia-blues: the permission mode).
const LeadStatus = "perm";
const RightArrow = "";
const LeftArrow = "";
const RightCap = "";
const SeamWidth = visibleWidth(RightArrow);
type Tone = keyof Theme["colors"];
type Segment = { face: string; background: Color };
const MinGap = 2;
const EdgePadding = 2;
const MaxSessionCells = 32;
const UsageRecheckMs = 60_000;

function color(theme: Theme, role: string, fallback: Tone): Color {
  return extensionColor(theme, `montifier-footer.${role}`, fallback);
}

function formatWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1000)}k`;
}

// Only the badge changes with the mode. Keep the `(OFF)` warning red when not attached.
function modeSegment(theme: Theme, mode: string): Segment {
  if (mode === "AUTO-EDIT") {
    return segment(theme, mode, color(theme, "autoEdit", "muted"),
      color(theme, "autoEditText", "toolPendingBg"), true);
  }
  const paper = mode === "MANUAL" ? color(theme, "manual", "accent") :
    color(theme, "autoRun", "error");
  return segment(theme, mode, paper, color(theme, "text", "toolPendingBg"), true);
}

// Mode and pending reviews come before ancillary status, especially on small panes.
function statusParts(statuses: ReadonlyMap<string, string>, theme: Theme): Segment[] {
  const rank = (key: string) => key === LeadStatus ? 0 : key === "permission-focus" ? 1 : 2;
  const keys = [...statuses.keys()].filter((key) => key !== "memory" && key !== "mcp")
    .sort((first, second) => rank(first) - rank(second) || first.localeCompare(second));
  const otherPapers: Tone[] = ["border", "toolTitle", "customMessageLabel"];
  let other = 0;
  return keys.map((key) => {
    const text = stripTerminalSequences(statuses.get(key) ?? "").replace(/\s+/g, " ").trim();
    switch (key) {
      case LeadStatus: return modeSegment(theme, text);
      case "permission-focus": return reviewSegment(theme, text);
      default: {
        const paper = otherPapers[other++ % otherPapers.length]!;
        return segment(theme, text, theme.colors[paper], theme.colors.toolPendingBg);
      }
    }
  });
}

function segment(theme: Theme, text: string, background: Color, ink: Color, bold = false): Segment {
  return { background, face: theme.style(` ${text} `, { fg: ink, bg: background, bold }) };
}

function reviewSegment(theme: Theme, text: string): Segment {
  return segment(theme, text, theme.colors.warning, theme.colors.toolPendingBg, true);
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

function contextPart(ctx: ExtensionContext, usage: FooterView["usage"], theme: Theme,
                     reserveTokens: number): { full: Segment; compact: Segment } | undefined {
  const limit = usage?.contextWindow ?? ctx.model?.contextWindow;
  if (!limit) return undefined;
  const window = formatWindow(limit);
  const track = color(theme, "contextTrack", "customMessageBg");
  const trackInk = color(theme, "contextText", "text");
  if (usage?.percent == null) {
    const unknown = segment(theme, `? · ${window}`, track, trackInk);
    unknown.face += theme.style(RightCap, { fg: track });
    return { full: unknown, compact: unknown };
  }

  const meter = contextMeter(usage.percent, window, 100 * reserveTokens / limit);
  const role = meter.tone === "error" ? "contextError" :
    meter.tone === "warning" ? "contextWarning" : "contextFill";
  const fill = color(theme, role, meter.tone);
  const filledInk = color(theme, "contextFillText", "toolPendingBg");
  // Powerline uses the segment background for the left triangle. Approximate the adjacent
  // light shade with 25% ink since the triangle already occupies the glyph cell.
  const tip = meter.filled.startsWith("░") ? mixColors(fill, filledInk, 0.25, "srgb") : fill;
  const battery = (body: string, background = fill): Segment => ({
    background, face: body + theme.style(RightCap, { fg: fill }),
  });
  const filled = (text: string) => theme.style(text, { fg: filledInk, bg: fill, bold: true });
  const face = filled(meter.filled) + theme.style(meter.fraction, { fg: fill, bg: track }) +
    theme.style(meter.track, { fg: trackInk, bg: track, bold: true });
  return { full: battery(face, tip), compact: battery(filled(` ${meter.label} `)) };
}

// The right side uses the dark-to-light red ramp from the personal Monty tmux theme.
function sessionParts(ctx: ExtensionContext, theme: Theme): Segment[] {
  const ink = color(theme, "text", "toolPendingBg");
  const parts = [segment(theme, ctx.model?.id ?? "no-model", color(theme, "model", "mdHeading"), ink)];
  if (ctx.model?.reasoning && ctx.thinkingLevel) {
    const level = ctx.thinkingLevel === "off" ? "thinking off" : ctx.thinkingLevel;
    parts.push(segment(theme, level, color(theme, "thinking", "searchMatchText"), ink, true));
  }
  return parts;
}

// Keep the gap between Powerline groups. The star stays on the terminal's centre line until
// a group pushes it aside. Drop the stripes, then the star, before taking a cell from a label.
function middleBand(theme: Theme, width: number, left: number, gap: number): Segment {
  const background = color(theme, "band", "customMessageBg");
  const fill = (cells: number) => theme.style(" ".repeat(cells), { bg: background });
  const blue = color(theme, "canton", "selectedBg");
  const white = color(theme, "star", "text");
  const badge = theme.style(LeftArrow, { fg: blue, bg: background }) +
    theme.style(" ★ ", { fg: white, bg: blue, bold: true }) +
    theme.style(RightArrow, { fg: blue, bg: background });
  const badgeWidth = visibleWidth(badge);
  const spare = gap - badgeWidth;
  if (spare < 2 * MinGap) return { background, face: fill(gap) };

  const centre = Math.floor((width - badgeWidth) / 2) - left;
  const before = Math.max(MinGap, Math.min(centre, spare - MinGap));
  const after = spare - before;
  const red = theme.style("━━━", { fg: color(theme, "stripe", "borderAccent"), bg: background });
  const light = theme.style("━━", { fg: white, bg: background });
  const stripeWidth = visibleWidth(red + light);
  if (Math.min(before, after) < stripeWidth + MinGap) {
    return { background, face: fill(before) + badge + fill(after) };
  }
  const face = fill(before - stripeWidth) + red + light + badge + light + red +
    fill(after - stripeWidth);
  return { background, face };
}

/** Replaces pi's footer with one line: extension statuses left, session facts right. */
export default function footer(pi: ExtensionAPI): void {
  let repaint: (() => void) | undefined;
  let recheck: ReturnType<typeof setInterval> | undefined;
  let reserveTokens = 0;

  // getSettings() clones all settings. Keep it off the render path, including spinner frames.
  function updateReserve(model: ExtensionContext["model"]): void {
    const settings = pi.getSettings().compaction;
    const override = model && settings?.modelOverrides?.[`${model.provider}/${model.id}`];
    reserveTokens = settings?.enabled === false ? 0 :
      override?.reserveTokens ?? settings?.reserveTokens ?? DEFAULT_COMPACTION_SETTINGS.reserveTokens;
  }

  pi.on("model_select", ({ model }) => updateReserve(model));
  pi.on("agent_start", (_event, ctx) => updateReserve(ctx.model));
  pi.on("session_info_changed", () => repaint?.());
  pi.on("session_shutdown", () => clearInterval(recheck));

  // Set again at every session start: the context of the session before is no longer valid.
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    updateReserve(ctx.model);

    ctx.ui.setFooter((tui, theme, footerData) => {
      const view: FooterView = {
        tui, theme, cwd: ctx.sessionManager.getCwd(), branch: footerData.getGitBranch(),
      };
      // Pi rebuilds the whole branch for getContextUsage(). Its append-only session changes
      // leaf on message completion, tool results, edits, compaction and branch navigation.
      let lastLeaf: string | null | undefined;
      let lastModel: ExtensionContext["model"];
      let lastWindow: number | undefined;
      function updateUsage(force = false): void {
        const leaf = ctx.sessionManager.getLeafId();
        const model = ctx.model;
        if (!force && leaf === lastLeaf && model === lastModel &&
            model?.contextWindow === lastWindow) return;
        view.usage = ctx.getContextUsage();
        lastLeaf = leaf;
        lastModel = model;
        lastWindow = model?.contextWindow;
      }

      // Recheck even in a quiet pane, but don't cause an idle redraw for unchanged usage.
      const timer = setInterval(() => {
        const previous = view.usage;
        updateUsage(true);
        if (previous?.tokens !== view.usage?.tokens ||
            previous?.contextWindow !== view.usage?.contextWindow) tui.requestRender();
      }, UsageRecheckMs);
      timer.unref();
      recheck = timer;

      const stopWatching = footerData.onBranchChange(() => {
        view.branch = footerData.getGitBranch();
        tui.requestRender();
      });
      const ownRepaint = () => tui.requestRender();
      repaint = ownRepaint;
      pi.events.emit("montifier:footer", view);

      return {
        dispose() {
          clearInterval(timer);
          stopWatching();
          if (repaint === ownRepaint) {
            repaint = undefined;
            pi.events.emit("montifier:footer", undefined);
          }
        },
        invalidate() {},
        render(width: number): string[] {
          const statuses = footerData.getExtensionStatuses();
          view.mcp = statuses.get("mcp");
          updateUsage();
          const left = statusParts(statuses, theme);
          const leftWidth = groupWidth(left);
          const inset = Math.min(EdgePadding, Math.max(0, Math.floor((width - 1) / 2)));
          const pad = " ".repeat(inset);
          const innerWidth = width - 2 * inset;
          const rightBudget = innerWidth - leftWidth - (left.length ? MinGap : 0);
          const right = sessionParts(ctx, theme);
          const context = contextPart(ctx, view.usage, theme, reserveTokens);
          if (context) right.push(context.full);
          while (right.length > 1 && groupWidth(right) > rightBudget) right.shift();
          // On narrow terminals drop the graphic before the number; never hide a pending review for it.
          if (context && groupWidth(right) > rightBudget) right[0] = context.compact;
          if (groupWidth(right) > rightBudget) right.length = 0;
          // Reserve the other fields first. Fit the name into the remaining space next to MODE.
          const room = innerWidth - leftWidth - groupWidth(right) - MinGap - SeamWidth - 2;
          const name = replaceControlCharacters(stripTerminalSequences(pi.getSessionName() ?? "")).trim();
          if (name && room >= 3) {
            const label = truncateToWidth(name, Math.min(MaxSessionCells, room));
            left.splice(statuses.has(LeadStatus) ? 1 : 0, 0,
              segment(theme, label, color(theme, "session", "accent"),
                color(theme, "text", "toolPendingBg"), true));
          }
          const leftCells = groupWidth(left);
          const gap = innerWidth - leftCells - groupWidth(right);
          if (gap < 0) {
            const pending = statuses.get("permission-focus");
            const priority = pending ? reviewSegment(theme, pending).face : powerline(theme, left);
            return [pad + truncateToWidth(priority, innerWidth) + pad];
          }
          const band = middleBand(theme, innerWidth, leftCells, gap);
          return [pad + powerline(theme, [...left, band, ...right], left.length + 1) + pad];
        },
      };
    });
  });
}
