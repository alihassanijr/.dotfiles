// Style Pi's transcript; compact prompts only in regular mode. Touch only the mounted session,
// never prototypes.
import { UserMessageComponent, type Theme } from "@earendil-works/pi-coding-agent";
import {
  Container, Editor, Spacer, stripTerminalSequences, type Component, type TUI,
} from "@earendil-works/pi-tui";
import { blockRenderer } from "./blocks.ts";
import type { FileReview } from "./file-review.ts";
import { activeEdits } from "./vim/edits.ts";
import { attachTranscript } from "./vim/transcript.ts";

// Native user-message marks the top and bottom padding rows as terminal prompt boundaries.
const ZoneStart = "\x1b]133;A\x07";
const ZoneEnd = "\x1b]133;B\x07\x1b]133;C\x07";
type Render = Component["render"];

function panelRenderer(message: UserMessageComponent, native: Render, theme: Theme): Render {
  let cached: { source: readonly string[]; width: number; rows: string[] } | undefined;
  return (width) => {
    if (width < 12) return native.call(message, width);
    const source = native.call(message, width - 5); // Two outer cells on each side, one left rail.
    if (cached?.source === source && cached.width === width) return cached.rows;
    const top = source[0], bottom = source[source.length - 1];
    // Never strip content: require both of the pinned renderer's known, empty padding rows.
    if (source.length < 3 || !top?.startsWith(ZoneStart) || !bottom?.startsWith(ZoneEnd) ||
        stripTerminalSequences(top).trim() || stripTerminalSequences(bottom).trim()) {
      return native.call(message, width);
    }
    const last = source.length - 2;
    const rows: string[] = [];
    const rail = theme.style("▏", { fg: "mdHeading", bg: "userMessageBg" });
    for (let index = 1; index <= last; index++) {
      // The regular renderer recognizes prompt markers at the start of the row only.
      const markers = (index === 1 ? ZoneStart : "") + (index === last ? ZoneEnd : "");
      rows.push(markers + "  " + rail + source[index] + "  ");
    }
    cached = { source, width, rows };
    return rows;
  };
}

// The SDK exposes UserMessageComponent but no user-message renderer hook. Keep native Markdown,
// wrapping, scrollback and message identity. Unknown host layouts retain native rendering.
export function styleTranscript(tui: TUI, header: Component, theme: Theme,
  reviews: FileReview): (() => void) | undefined {
  const index = tui.children.findIndex((node) => node instanceof Container &&
    node.children[0] instanceof Container && node.children[0].children.includes(header));
  if (index < 0) return;
  const document = tui.children[index];
  const widgets = tui.children[index + 3];
  const chat = document instanceof Container ? document.children[2] : undefined;
  if (!(chat instanceof Container) || !(widgets instanceof Container)) return;

  // Vim mode reads and paints the transcript through the document's rendering.
  const detachTranscript = attachTranscript(document as Container, chat);
  const panels = new WeakMap<Component, { native: Render; styled: Render }>();
  const decorate = (item: Component): void => {
    // A message edited in Vim mode shows its edit, also after a restart or a branch switch.
    activeEdits()?.display(item);
    if (panels.has(item)) return;
    const native = item.render;
    let styled = blockRenderer(item, theme, tui, reviews);
    if (tui.mode === "regular" && item instanceof UserMessageComponent) {
      styled = panelRenderer(item, styled ?? native, theme);
    }
    if (!styled) return;
    panels.set(item, { native, styled });
    item.render = styled;
  };
  for (const item of chat.children) decorate(item);
  const add = chat.addChild;
  const append = (item: Component): void => { decorate(item); add.call(chat, item); };
  chat.addChild = append;

  // Hide only the empty widget slot's spacer above the composer, never a widget or a dialog.
  const render = widgets.render;
  const tight = (width: number) => widgets.children.length === 1 && widgets.children[0] instanceof Spacer
    ? [] : render.call(widgets, width);
  if (tui.mode === "regular") widgets.render = tight;
  // The permission dialog mounts in the composer's slot. Unknown layouts keep every review key.
  const composer = tui.children.find((node) => node instanceof Container &&
    node.children.some((child) => child instanceof Editor));
  const unwatch = composer instanceof Container ? reviews.watchComposer(composer) : undefined;
  tui.requestRender();
  return () => {
    detachTranscript();
    unwatch?.();
    if (widgets.render === tight) widgets.render = render;
    if (chat.addChild === append) chat.addChild = add;
    for (const item of chat.children) {
      const saved = panels.get(item);
      if (saved && item.render === saved.styled) item.render = saved.native;
    }
  };
}
