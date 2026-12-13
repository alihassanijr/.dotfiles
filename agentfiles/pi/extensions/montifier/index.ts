// Montifier's TUI identity: Monticello's dome, pediment and columned portico in plain ASCII.
import { VERSION, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import { colorToHex, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { compactPrompts } from "./prompts.ts";

const Monticello = [
  "               _i_",
  "            .-'___'-.",
  "       ____/____|____\\____",
  "  ____|_______/^^^\\_______|____",
  " | []  []  []/_____\\[]  []  [] |",
  " |___________|I I I|___________|",
  "            /_______\\",
];

function drawHeader(width: number, theme: Theme): string[] {
  if (width < 55) return [truncateToWidth("  " + theme.bold(theme.fg("accent", "/^\\  Montifier")), width)];
  return Monticello.map((line, index) => {
    const art = theme.fg(index < 3 ? "mdHeading" : "border", line.padEnd(35));
    const label = index === 3 ? theme.bold(theme.fg("text", "Montifier")) :
      index === 4 ? theme.fg("accent", `v${VERSION}`) : "";
    const plate = art + label;
    return "  " + theme.bg("toolPendingBg", plate + " ".repeat(Math.max(0, 51 - visibleWidth(plate))));
  });
}

export default function montifier(pi: ExtensionAPI): void {
  let restoreCanvas: (() => void) | undefined;
  pi.on("session_shutdown", () => restoreCanvas?.());
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    ctx.ui.setHeader((tui, theme) => {
      let disposed = false;
      let detach: (() => void) | undefined;
      const terminal = tui.terminal;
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
        terminal.write(`\x1b]11;${colorToHex(theme.colors.toolPendingBg)}\x07`);
        restoreCanvas = reset;
        process.once("exit", reset);
      }
      const header = {
        render: (width: number) => drawHeader(width, theme),
        invalidate() {},
        dispose() {
          disposed = true;
          if (terminal.setTitle === montifierTitle) terminal.setTitle = setTitle;
          reset();
          detach?.();
        },
      };
      // The host inserts the header into its document after this factory returns.
      queueMicrotask(() => { if (!disposed) detach = compactPrompts(tui, header, theme); });
      return header;
    });
  });
}
