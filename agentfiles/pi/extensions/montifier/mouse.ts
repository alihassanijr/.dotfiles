// Pi 1.10 handles wheel reports before handleMouseEvent and consumes both before extensions'
// terminal listeners. Keep wheel routing intact. Of the remaining reports, only a real drag
// should reach native text selection, never a component, link, scrollbar or dialog button.
import type { TUI } from "@earendil-works/pi-tui";

interface MouseReport {
  button: number;
  x: number;
  y: number;
  release: boolean;
}

// Delay the press until the pointer moves. A press/release at the same cell does nothing.
export function dragOnly(select: (report: MouseReport) => void) {
  let press: MouseReport | undefined;
  let dragging = false;
  return (event: MouseReport) => {
    if (event.release) {
      if (dragging) select(event);
      press = undefined;
      dragging = false;
      return;
    }
    if ((event.button & 32) === 0) {
      press = (event.button & 3) === 0 ? event : undefined;
      dragging = false;
      return;
    }
    if ((event.button & 3) !== 0) return;
    if (press) {
      if (event.x === press.x && event.y === press.y) return;
      select(press);
      press = undefined;
      dragging = true;
    }
    if (dragging) select(event);
  };
}

export function disableClicks(tui: TUI): (() => void) | undefined {
  if (tui.mode !== "fullscreen") return () => {};
  // Pi passes a proxy that wraps each method read in a fresh closure. Restore the renderer
  // method itself, not another layer of those closures on each /reload. Never edit a prototype.
  const prototype = Reflect.getPrototypeOf(tui);
  const native = prototype && Reflect.get(prototype, "handleMouseEvent");
  const select = Reflect.get(tui, "handleSelectionMouseEvent");
  if (typeof native !== "function" || typeof select !== "function") return undefined;
  const drag = dragOnly((event) => Reflect.apply(select, tui, [event]));
  if (!Reflect.set(tui, "handleMouseEvent", drag)) return undefined;
  return () => { Reflect.set(tui, "handleMouseEvent", native); };
}
