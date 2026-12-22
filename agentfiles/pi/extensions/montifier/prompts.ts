// Style Pi's transcript; compact prompts only in regular mode. Touch only the mounted session,
// never prototypes.
import {
  type ExtensionContext, type Theme, UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import {
  type Component, Container, Editor, isKeyRelease, type KeyId, matchesKey, Spacer,
  stripTerminalSequences, type TUI,
} from "@earendil-works/pi-tui";
import { blockRenderer, regularUserRenderer } from "./blocks.ts";
import type { FileReview } from "./file-review.ts";
import { regularViewportTop } from "./vim/compat.ts";
import { activeEdits } from "./vim/edits.ts";
import { activeTranscript, attachTranscript } from "./vim/transcript.ts";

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
  reviews: FileReview, ctx: ExtensionContext, vimKey: KeyId): (() => void) | undefined {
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
    const boxed = blockRenderer(item, theme, reviews);
    if (!boxed) return;
    let styled = boxed;
    if (item instanceof UserMessageComponent) {
      // Pi keeps the same components when /settings changes renderers.
      const rail = panelRenderer(item, regularUserRenderer(item, theme), theme);
      styled = (width) => tui.mode === "regular" ? rail(width) : boxed(width);
    }
    panels.set(item, { native, styled });
    item.render = styled;
  };
  for (const item of chat.children) decorate(item);
  const add = chat.addChild;
  const append = (item: Component): void => { decorate(item); add.call(chat, item); };
  chat.addChild = append;

  // Hide only the empty widget slot's spacer above the composer, never a widget or a dialog.
  const render = widgets.render;
  const tight = (width: number) => tui.mode === "regular" && widgets.children.length === 1 &&
    widgets.children[0] instanceof Spacer ? [] : render.call(widgets, width);
  widgets.render = tight;
  // Pi mounts the composer just after the above-editor widgets. During /reload that slot
  // can still hold the reload box, not an Editor. Unknown layouts keep every review key.
  const composer = tui.children[index + 4];
  const unwatch = composer instanceof Container ? reviews.watchComposer(composer) : undefined;

  // Pi renders the document first, then pending messages, status, widgets above, composer,
  // widgets below and footer. Group those six slots so we can measure them in the same pass.
  // Fullscreen lays out the original slots directly through its own VStack.
  const dock = new Container();
  if (index === 0 && tui.children.length === 7 &&
      tui.children.every((item) => item instanceof Container)) {
    dock.children = tui.children.splice(1, 6, dock);
    const renderDock = dock.render.bind(dock);
    dock.render = (width) => {
      const rows = renderDock(width);
      const transcript = activeTranscript();
      if (tui.mode !== "regular" || transcript?.document !== document) return rows;

      const documentHeight = transcript.lines.length;
      const top = regularViewportTop(tui, width);
      // A shorter replacement document that ends above the old viewport forces Pi to redraw.
      const visible = top > documentHeight ? documentHeight : documentHeight - top;
      const gap = tui.terminal.rows - visible - rows.length;
      return gap > 0 ? [...Array<string>(gap).fill(""), ...rows] : rows;
    };
  }

  // Only page from the focused composer. Pickers, autocomplete and permission dialogs own
  // their keys. Ctrl+P takes over at the current page; typing returns to live output.
  const unpage = ctx.ui.onTerminalInput((data) => {
    if (tui.mode !== "regular" || !(composer instanceof Container) || isKeyRelease(data) ||
        data === "\x1b[I" || data === "\x1b[O") return;
    const editor = composer.children[0];
    if (!(editor instanceof Editor) || !editor.focused || editor.capturesViewportInput) return;
    const transcript = activeTranscript();
    if (transcript?.page(tui, data)) return { consume: true };
    if (!matchesKey(data, vimKey)) transcript?.closeRegularView();
  });
  tui.requestRender();
  return () => {
    unpage();
    const dockIndex = tui.children.indexOf(dock);
    if (dockIndex >= 0) tui.children.splice(dockIndex, 1, ...dock.children);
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
