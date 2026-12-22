import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { type Color, mixColors, type TUI } from "@earendil-works/pi-tui";
import { extensionColor } from "../../shared/theme.ts";

const FrameMs = 200;
const CycleFrames = 16;
const TypingPauseMs = 750;

const EnableFocus = "\x1b[?1004h";
const DisableFocus = "\x1b[?1004l";
const FocusIn = "\x1b[I";
const FocusOut = "\x1b[O";

// Pi 1.10 keeps the same terminal when switching renderers. Observe complete sequences after
// StdinBuffer has separated keys from pastes, before fullscreen consumes the focus reports.
function watchPaneFocus(tui: TUI, onFocus: (focused: boolean) => void): (() => void) | undefined {
  const { terminal } = tui;
  const { start, stop, restoreOnExit } = terminal;
  const forward = Reflect.get(terminal, "forwardInputSequence");
  if (typeof forward !== "function" || !restoreOnExit) return;

  function input(sequence: string): void {
    if (sequence === FocusIn || sequence === FocusOut) {
      onFocus(sequence === FocusIn);
      // Fullscreen also uses focus loss to end mouse gestures. Regular mode has no handler.
      if (tui.mode === "regular") return;
    }
    forward.call(terminal, sequence);
  }
  if (!Reflect.set(terminal, "forwardInputSequence", input)) return;

  // Fullscreen owns its own focus reporting. In regular mode, release ours whenever Pi
  // hands the terminal back, including Ctrl+G, suspend and a switch to fullscreen.
  let reporting = false;
  function enable(): void {
    reporting = tui.mode === "regular";
    if (reporting) terminal.write(EnableFocus);
  }
  function disable(): void {
    if (reporting) terminal.write(DisableFocus);
    reporting = false;
  }

  terminal.start = (onInput, onResize) => {
    start.call(terminal, onInput, onResize);
    enable();
    onFocus(true);
  };
  terminal.stop = () => {
    disable();
    onFocus(false);
    stop.call(terminal);
  };
  terminal.restoreOnExit = (before, after) => {
    restoreOnExit.call(terminal, reporting ? DisableFocus + before : before, after);
  };
  enable(); // Pi starts the terminal before loading extensions.

  return () => {
    disable();
    terminal.start = start;
    terminal.stop = stop;
    terminal.restoreOnExit = restoreOnExit;
    Reflect.set(terminal, "forwardInputSequence", forward);
  };
}

export function attachWorkingIndicator(pi: ExtensionAPI, tui: TUI, ui: ExtensionUIContext) {
  // An empty frame list stops Pi's loader interval without removing the Working message.
  ui.setWorkingIndicator({ frames: [] });
  const { theme } = ui;
  const workingColor = () => extensionColor(theme, "montifier.composer.working", "accent");

  // Focus reports are transitions, not a query for the initial state.
  let paneFocused = true;
  let composerFocused = true;
  let working = false;
  let pending = false;
  let resumeAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let step = 0;
  let glow: Color | undefined;

  function advance(): void {
    step = (step + 1) % CycleFrames;
    const amount = (1 - Math.cos(2 * Math.PI * step / CycleFrames)) / 2;
    const peak = extensionColor(theme, "montifier.composer.glow", "text");
    glow = mixColors(workingColor(), peak, amount, "srgb");
    tui.requestRender();
    timer = setTimeout(advance, FrameMs);
  }

  // While typing, keep only the wake-up after the last key, not a ticking animation.
  function schedule(): void {
    clearTimeout(timer);
    step = 0;
    glow = undefined;
    if (!working || pending || !paneFocused || !composerFocused) return;
    const remaining = resumeAt - performance.now();
    timer = setTimeout(advance, remaining > 0 ? remaining : FrameMs);
  }

  const unwatch = watchPaneFocus(tui, (focused) => {
    if (paneFocused === focused) return;
    paneFocused = focused;
    schedule();
    if (working && !pending && composerFocused) tui.requestRender();
  });
  if (!unwatch) ui.notify("Montifier: terminal focus reporting unavailable", "warning");

  const unsubscribe = pi.events.on("permission-focus:pending", (value) => {
    if (pending === value) return;
    pending = value === true;
    schedule();
    // The queue's footer status change requests the redraw.
  });

  return {
    frame(text: string): string {
      const fg = pending ? extensionColor(theme, "montifier.composer.pending", "warning") :
        working ? glow ?? workingColor() : extensionColor(theme, "montifier.composer.border", "text");
      return theme.style(text, { fg, bold: true });
    },
    onWorking(active: boolean) {
      working = active;
      schedule();
    },
    onFocus(focused: boolean) {
      composerFocused = focused;
      schedule();
    },
    onInput() {
      if (!working) return;
      resumeAt = performance.now() + TypingPauseMs;
      schedule();
    },
    dispose() {
      clearTimeout(timer);
      unsubscribe();
      unwatch?.();
      ui.setWorkingIndicator();
    },
  };
}
