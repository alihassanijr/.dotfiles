// Vim mode: the composer gives way to a pill, the canvas takes the theme's Vim color, and Vim
// keys move through the conversation. Scrolling needs fullscreen: only there does Pi own the
// transcript's viewport.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import {
  colorToHex, isKeyRelease, type KeyId, matchesKey, parseKey, truncateToWidth, type TUI,
  TuiAltScreen,
} from "@earendil-works/pi-tui";
import { extensionColor, themeColor } from "../../shared/theme.ts";

const DefaultKey = "ctrl+p";
// The footer's powerline caps, pointing outward.
const LeftCap = "\ue0b2";
const RightCap = "\ue0b0";

// `vimModeKey` in config.json beside this extension, or the default.
function configuredKey(): KeyId {
  try {
    const file = join(getAgentDir(), "extensions", "montifier", "config.json");
    const { vimModeKey } = JSON.parse(readFileSync(file, "utf8")) as { vimModeKey?: unknown };
    if (typeof vimModeKey === "string" && vimModeKey.trim()) return vimModeKey.trim() as KeyId;
  } catch {
    // No config, or an unreadable one: the default key.
  }
  return DefaultKey;
}

function vimMode(tui: TUI, theme: Theme, key: KeyId, done: () => void) {
  const terminal = tui.terminal;
  const scroller = tui instanceof TuiAltScreen ? tui : undefined;
  // Only a theme that supplies a Vim canvas changes the terminal's background.
  const canvas = themeColor(theme, "montifier.vim.canvas");
  const reset = () => terminal.write("\x1b]111\x07");
  if (canvas) {
    terminal.write(`\x1b]11;${colorToHex(canvas)}\x07`);
    process.once("exit", reset);
  }
  // Back to the canvas Montifier keeps for the theme, or the terminal's own.
  let left = false;
  const restore = () => {
    if (left) return;
    left = true;
    if (!canvas) return;
    process.off("exit", reset);
    if (theme.name !== "monty") return reset();
    const own = extensionColor(theme, "montifier.canvas", "toolPendingBg");
    terminal.write(`\x1b]11;${colorToHex(own)}\x07`);
  };
  let prefix = false;
  return {
    render(width: number): string[] {
      const paper = extensionColor(theme, "montifier.vim.pill", "accent");
      const ink = extensionColor(theme, "montifier.vim.pillText", "toolPendingBg");
      const pill = theme.style(LeftCap, { fg: paper }) +
        theme.style(" VIM MODE ", { fg: ink, bg: paper, bold: true }) +
        theme.style(RightCap, { fg: paper });
      const keys = scroller ? "j/k line · Ctrl+F/B page · gg/G ends · " : "scrolling needs fullscreen · ";
      const hint = theme.fg("muted", `  ${keys}i, q, Esc or ${key}: back to the prompt`);
      return ["", truncateToWidth(`  ${pill}${hint}`, width), ""];
    },
    handleInput(data: string): void {
      if (isKeyRelease(data)) return;
      const ended = prefix;
      prefix = false;
      if (matchesKey(data, key) || matchesKey(data, "i") || matchesKey(data, "q") ||
          matchesKey(data, "escape")) {
        restore();
        return done();
      }
      // Ctrl+F/B never get here: Pi's transcript paging takes them first (keybindings.json).
      if (!scroller) return;
      const name = parseKey(data);
      if (matchesKey(data, "j") || matchesKey(data, "down")) scroller.scrollBy(1);
      else if (matchesKey(data, "k") || matchesKey(data, "up")) scroller.scrollBy(-1);
      else if (matchesKey(data, "g")) {
        if (ended) scroller.scrollToTop();
        else prefix = true;
      } else if (name === "G" || name === "shift+g") scroller.scrollToBottom();
    },
    invalidate() {},
    // Also when the session ends while Vim mode is open.
    dispose: restore,
  };
}

/** Registers the shortcut that opens Vim mode in place of the composer. */
export function registerVimMode(pi: ExtensionAPI): void {
  const key = configuredKey();
  let open = false;
  pi.registerShortcut(key, {
    description: "Vim mode: move through the conversation with j/k, Ctrl+F/B, gg and G",
    handler: async (ctx) => {
      if (open || ctx.mode !== "tui") return;
      open = true;
      // permission-focus holds new permission dialogs until Vim mode closes.
      pi.events.emit("montifier:vim-mode", { open: true });
      try {
        await ctx.ui.custom<void>((tui, theme, _keys, done) =>
          vimMode(tui, theme, key, () => done()), { overlay: false });
      } finally {
        open = false;
        pi.events.emit("montifier:vim-mode", { open: false });
      }
    },
  });
}
