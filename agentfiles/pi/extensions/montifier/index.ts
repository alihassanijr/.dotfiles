// Montifier's TUI identity: Monticello's dome, pediment and columned portico in plain ASCII.
import { VERSION, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import { colorToHex, truncateToWidth } from "@earendil-works/pi-tui";
import { extensionColor } from "../../shared/theme.ts";
import { setComposerHooks } from "./editor.ts";
import { attachFileReview } from "./file-review.ts";
import { wheelOnly } from "./mouse.ts";
import { styleTranscript } from "./prompts.ts";
import { reportLines } from "./report.ts";
import { registerVimMode } from "./vim.ts";
import { MessageEdits, setActiveEdits } from "./vim/edits.ts";
import { attachWorkingIndicator } from "./working-indicator.ts";

// Every skill Pi offers: each is a `/skill:<name>` command.
function skillNames(pi: ExtensionAPI): string[] {
  return pi.getCommands().filter((command) => command.source === "skill")
    .map((command) => command.name.replace(/^skill:/, ""));
}

// How long the header's report stays before it is read again.
const ReportMaxAgeMs = 3000;

const Monticello = [
  "               _i_",
  "            .-'___'-.",
  "       ____/____|____\\____",
  "  ____|_______/^^^\\_______|____",
  " | []  []  []/_____\\[]  []  [] |",
  " |___________|I I I|___________|",
  "            /_______\\",
];

// On the terminal's own background, so the plate follows the canvas, Vim mode's included.
function drawHeader(width: number, theme: Theme): string[] {
  if (width < 55) return [truncateToWidth("  " + theme.bold(theme.fg("accent", "/^\\  Montifier")), width)];
  return Monticello.map((line, index) => {
    const art = theme.fg(index < 3 ? "mdHeading" : "border", line.padEnd(35));
    const label = index === 3 ? theme.bold(theme.fg("text", "Montifier")) :
      index === 4 ? theme.fg("accent", `v${VERSION}`) : "";
    return "  " + art + label;
  });
}

export default function montifier(pi: ExtensionAPI): void {
  const vimKey = registerVimMode(pi);
  // The header's logo and quick report, again, after anything has changed since startup.
  pi.registerCommand("info", {
    description: "Show Montifier's header and the quick report: context, memory, skills, extensions",
    handler: async (_args, ctx) => {
      const width = process.stdout.columns || 100;
      const report = reportLines(ctx.ui.theme, ctx, width, pi.getSettings().packages ?? [],
        skillNames(pi));
      ctx.ui.notify([...drawHeader(width, ctx.ui.theme), "", ...report].join("\n"), "info");
    },
  });
  let restoreCanvas: (() => void) | undefined;
  pi.on("session_shutdown", () => {
    restoreCanvas?.();
    setActiveEdits(undefined);
  });
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // Message edits from Vim mode, shown in the transcript of this session.
    setActiveEdits(new MessageEdits(ctx));
    ctx.ui.setHeader((tui, theme) => {
      let disposed = false;
      let detach: (() => void) | undefined;
      const reviews = attachFileReview(pi, ctx, tui);
      // A mode change replaces the renderer behind Pi's TUI proxy, not the header.
      let mouseMode: typeof tui.mode | undefined;
      let restoreMouse: (() => void) | undefined;
      const syncMouse = () => {
        if (mouseMode === tui.mode) return;
        mouseMode = tui.mode;
        restoreMouse = wheelOnly(tui);
        if (!restoreMouse) ctx.ui.notify("Montifier: using Pi's native mouse handling", "warning");
      };
      syncMouse();
      let report: { width: number; at: number; lines: string[] } | undefined;
      const terminal = tui.terminal;
      // Leave the tmux pane title to Zsh for this terminal's lifetime. Pi writes its title
      // between disposing the old header and mounting the new one on /reload and session switches.
      if (process.env.TMUX) terminal.setTitle = () => {};

      // The composer frame follows activity, independent of model or thinking level.
      const working = attachWorkingIndicator(pi, tui, ctx.ui);
      setComposerHooks(working);
      const reset = () => {
        if (restoreCanvas !== reset) return;
        restoreCanvas = undefined;
        process.off("exit", reset);
        terminal.write("\x1b]111\x07");
      };
      if (theme.name === "monty") {
        // OSC 11 changes this terminal's default canvas (just this pane in tmux), not Alacritty's config.
        const canvas = extensionColor(theme, "montifier.canvas", "toolPendingBg");
        terminal.write(`\x1b]11;${colorToHex(canvas)}\x07`);
        restoreCanvas = reset;
        process.once("exit", reset);
      }
      const header = {
        // The logo, then the quick report, as /info shows it. The report reads files: keep it
        // for a few seconds rather than build it every frame.
        render: (width: number) => {
          const now = Date.now();
          if (report?.width !== width || now - report.at > ReportMaxAgeMs) {
            report = { width, at: now,
              lines: reportLines(theme, ctx, width, pi.getSettings().packages ?? [],
                skillNames(pi)) };
          }
          return [...drawHeader(width, theme), "", ...report.lines];
        },
        invalidate: syncMouse,
        dispose() {
          disposed = true;
          setComposerHooks(undefined);
          working.dispose();
          reset();
          reviews.dispose();
          restoreMouse?.();
          detach?.();
        },
      };
      // The host inserts the header into its document after this factory returns.
      queueMicrotask(() => {
        if (!disposed) detach = styleTranscript(tui, header, theme, reviews, ctx, vimKey);
      });
      return header;
    });
  });
}
