// Montifier's TUI identity: Monticello's dome, pediment and columned portico in plain ASCII.
import { VERSION, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import { colorToHex, truncateToWidth } from "@earendil-works/pi-tui";
import { extensionColor } from "../../shared/theme.ts";
import { setComposerFrame } from "./editor.ts";
import { attachFileReview } from "./file-review.ts";
import { styleTranscript } from "./prompts.ts";
import { registerVimMode } from "./vim.ts";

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
  registerVimMode(pi);
  let restoreCanvas: (() => void) | undefined;
  pi.on("session_shutdown", () => restoreCanvas?.());
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    ctx.ui.setHeader((tui, theme) => {
      let disposed = false;
      let detach: (() => void) | undefined;
      const reviews = attachFileReview(pi, ctx, tui);
      const terminal = tui.terminal;
      // The composer frame in one color and bold, whatever the model or thinking level.
      setComposerFrame((text) => theme.style(text, {
        fg: extensionColor(theme, "montifier.composer.border", "text"), bold: true,
      }));
      // Pi sets the title after session_start and again on rename. Keep its session/cwd suffix.
      const setTitle = terminal.setTitle;
      const montifierTitle = (title: string) =>
        setTitle.call(terminal, title.replace(/^π - /, "Montifier - "));
      terminal.setTitle = montifierTitle;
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
        render: (width: number) => drawHeader(width, theme),
        invalidate() {},
        dispose() {
          disposed = true;
          setComposerFrame(undefined);
          if (terminal.setTitle === montifierTitle) terminal.setTitle = setTitle;
          reset();
          reviews.dispose();
          detach?.();
        },
      };
      // The host inserts the header into its document after this factory returns.
      queueMicrotask(() => { if (!disposed) detach = styleTranscript(tui, header, theme, reviews); });
      return header;
    });
  });
}
