// One-line footer for pi, in place of the built-in three lines.
//
//   <status texts>                    <directory> (<branch>) · <model> · <thinking> · <context>
//
// Left: the texts extensions set with ctx.ui.setStatus(), the permission mode first.
// Right: where the session runs and what it runs on. No token counts, no cost.
// A line too narrow for both sides drops parts of the right side, the directory first.

import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

type Paint = (color: "dim" | "warning" | "error", text: string) => string;

// The status shown first when an extension sets it (paranoia-blues: the permission mode).
const LeadStatus = "perm";
const Separator = " · ";
const MinGap = 2;
// Context use, in percent, from which the figure turns orange, then red.
const ContextWarning = 70;
const ContextError = 90;

function shortDirectory(directory: string): string {
  const fromHome = path.relative(os.homedir(), directory);
  if (fromHome === "") return "~";
  if (fromHome.startsWith("..") || path.isAbsolute(fromHome)) return directory;
  return `~${path.sep}${fromHome}`;
}

function formatWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1000)}k`;
}

// Status texts on one line each, the lead status first, the rest by key.
function statusTexts(statuses: ReadonlyMap<string, string>): string[] {
  const keys = [...statuses.keys()].sort((first, second) => {
    if (first === LeadStatus) return -1;
    if (second === LeadStatus) return 1;
    return first.localeCompare(second);
  });
  return keys.map((key) => (statuses.get(key) ?? "").replace(/\s+/g, " ").trim());
}

function contextPart(ctx: ExtensionContext, paint: Paint): string | undefined {
  const usage = ctx.getContextUsage();
  if (!usage) return undefined;
  const window = formatWindow(usage.contextWindow);
  if (usage.percent == null) return paint("dim", `? of ${window}`);

  const text = `${Math.round(usage.percent)}% of ${window}`;
  if (usage.percent > ContextError) return paint("error", text);
  if (usage.percent > ContextWarning) return paint("warning", text);
  return paint("dim", text);
}

// Each part is painted on its own: a colored part ends with a reset, which would cut an outer
// dim short.
function sessionParts(ctx: ExtensionContext, branch: string | null, paint: Paint): string[] {
  const directory = shortDirectory(ctx.sessionManager.getCwd());
  const parts = [
    paint("dim", branch ? `${directory} (${branch})` : directory),
    paint("dim", ctx.model?.id ?? "no-model"),
  ];
  if (ctx.model?.reasoning) {
    parts.push(paint("dim", ctx.thinkingLevel === "off" ? "thinking off" : ctx.thinkingLevel));
  }
  const context = contextPart(ctx, paint);
  if (context) parts.push(context);
  return parts;
}

/** Replaces pi's footer with one line: extension statuses left, session facts right. */
export default function footer(pi: ExtensionAPI): void {
  // Set again at every session start: the context of the session before is no longer valid.
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;

    ctx.ui.setFooter((tui, theme, footerData) => {
      const paint: Paint = (color, text) => theme.fg(color, text);
      const separator = paint("dim", Separator);
      const stopWatching = footerData.onBranchChange(() => tui.requestRender());

      return {
        dispose: stopWatching,
        invalidate() {},
        render(width: number): string[] {
          const left = statusTexts(footerData.getExtensionStatuses()).join(separator);
          const leftWidth = visibleWidth(left);
          let parts = sessionParts(ctx, footerData.getGitBranch(), paint);
          let right = parts.join(separator);
          while (parts.length > 1 && leftWidth + MinGap + visibleWidth(right) > width) {
            parts = parts.slice(1);
            right = parts.join(separator);
          }

          const gap = width - leftWidth - visibleWidth(right);
          if (gap >= MinGap || leftWidth === 0) {
            return [truncateToWidth(left + " ".repeat(Math.max(0, gap)) + right, width)];
          }
          return [truncateToWidth(left, width)];
        },
      };
    });
  });
}
