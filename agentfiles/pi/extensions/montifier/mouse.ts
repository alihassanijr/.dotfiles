// Pi 1.10 routes wheel reports before handleMouseEvent and consumes both before extensions'
// terminal listeners. Leave scrolling alone and ignore the entire non-wheel gesture: forwarding
// even a small drag can start a selection that a suppressed click cannot clear.
import { type TUI, TuiAltScreen } from "@earendil-works/pi-tui";

export function wheelOnly(tui: TUI): (() => void) | undefined {
  if (tui.mode !== "fullscreen") return () => {};
  if (!(tui instanceof TuiAltScreen) || typeof tui.resetTextSelection !== "function" ||
      typeof Reflect.get(tui, "parseWheelEvent") !== "function") return undefined;

  // Pi passes a proxy that wraps each method read in a fresh closure. Restore the renderer
  // method itself, not another layer of those closures on each /reload. Never edit a prototype.
  const prototype = Reflect.getPrototypeOf(tui);
  const native = prototype && Reflect.get(prototype, "handleMouseEvent");
  if (typeof native !== "function") return undefined;
  // /reload can reuse a renderer with a selection from the previous extension still painted.
  tui.resetTextSelection();
  if (!Reflect.set(tui, "handleMouseEvent", () => {})) return undefined;
  return () => { Reflect.set(tui, "handleMouseEvent", native); };
}
