// Every place Vim mode reaches past Pi's public API, in one file. Each read checks the shape it
// finds and returns undefined (or false) when it does not match, so a Pi upgrade that moves these
// turns the feature off instead of breaking Pi. Checked against Pi 1.10.0, with the regular
// transcript layout updated for Pi 1.11.0.
import type { AssistantMessageComponent, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Component, ScrollView, type TUI } from "@earendil-works/pi-tui";

// The fullscreen transcript's scroll view: `TuiAltScreen.getPrimaryScrollView()` or, failing
// that, the last layout frame's `primaryScrollView` (pi-tui `tui-alt-screen.ts:352`).
export function transcriptView(tui: TUI): ScrollView | undefined {
  try {
    const getter = Reflect.get(tui, "getPrimaryScrollView");
    const viaGetter = typeof getter === "function" ? Reflect.apply(getter, tui, []) : undefined;
    if (viaGetter instanceof ScrollView) return viaGetter;
    const layout = Reflect.get(tui, "currentLayout");
    const fromLayout = layout && typeof layout === "object" ?
      Reflect.get(layout, "primaryScrollView") : undefined;
    return fromLayout instanceof ScrollView ? fromLayout : undefined;
  } catch {
    return undefined;
  }
}

// TuiMainScreen clears vacated rows without pulling scrollback back onto the screen.
// A resize or a forced redraw starts a new layout instead of retaining that origin.
export function regularViewportTop(tui: TUI, width: number): number {
  const previous = Reflect.get(tui, "previousViewportTop");
  if (typeof previous !== "number" || Reflect.get(tui, "previousWidth") !== width ||
      Reflect.get(tui, "previousHeight") !== tui.terminal.rows) return 0;
  return previous;
}

// Regular mode composites overlays after Container.render has recorded each child's rows
// (pi-tui tui.ts, TuiMainScreen.prepareFrame). The document is first, then the entire input
// dock, including reviews. Reading the frame avoids rendering the dock and footer twice.
export function regularTranscriptArea(tui: TUI): { row: number; height: number } | undefined {
  const frame = Reflect.get(tui, "childLines");
  if (typeof frame?.height !== "number" || frame.width !== tui.terminal.columns ||
      !Array.isArray(frame.children) || frame.children[0] !== tui.children[0]) return;

  // Pi 1.11 stores rendered rows for wrapped components and a nested layout for plain containers.
  const document = frame.entries?.[0];
  let documentHeight: number;
  if (document?.kind === "lines" && Array.isArray(document.lines)) {
    documentHeight = document.lines.length;
  } else if (document?.kind === "nested" && typeof document.childLines?.height === "number") {
    documentHeight = document.childLines.height;
  } else {
    return;
  }

  // Montifier groups the six dock slots. Their native height excludes the padding above
  // them, so Vim and the panel can use the freed space without covering the composer.
  if (frame.children.length === 2 && frame.children[1] === tui.children[1]) {
    const dock = Reflect.get(frame.children[1], "childLines");
    if (typeof dock?.height === "number" && dock.width === frame.width) {
      return { row: 0, height: Math.max(0, tui.terminal.rows - dock.height) };
    }
  }

  // With Pi's ungrouped slots, an overlay above the last visible row range would force
  // TuiMainScreen to clear and replay terminal scrollback.
  const origin = Math.max(0, frame.height - tui.terminal.rows);
  const top = Math.max(origin, regularViewportTop(tui, frame.width));
  return { row: top - origin, height: Math.max(0, documentHeight - top) };
}

// Hide Pi's "Jump to latest message" label while Vim mode moves the view: the private
// `scrollToEndIndicator` option of `TuiAltScreen` (`tui-alt-screen.ts:259,1670`). Returns the undo.
export function hideJumpToLatest(tui: TUI): () => void {
  const label = Reflect.get(tui, "scrollToEndIndicator");
  if (typeof label !== "function") return () => {};
  Reflect.set(tui, "scrollToEndIndicator", undefined);
  return () => {
    if (Reflect.get(tui, "scrollToEndIndicator") === undefined) {
      Reflect.set(tui, "scrollToEndIndicator", label);
    }
  };
}

// The session entry a rendered user or assistant message came from: the private `messageId` of
// Pi's message components (`user-message.ts:18`, `assistant-message.ts:41`).
export function messageIdOf(component: Component): string | undefined {
  const id = Reflect.get(component, "messageId");
  return typeof id === "string" && id ? id : undefined;
}

// Messages shown live carry no `messageId` until the session is loaded again. These read what
// they show instead: a user message's private `text`, an answer's private `lastMessage`.
export function userTextOf(component: Component): string | undefined {
  const text = Reflect.get(component, "text");
  return typeof text === "string" ? text : undefined;
}

export function lastMessageOf(component: Component): object | undefined {
  const message = Reflect.get(component, "lastMessage");
  return message && typeof message === "object" ? message : undefined;
}

// Pi's public setHideThinkingBlock would change every run in the answer. Use the same
// per-run override as Pi's thinking renderer, without sending a synthetic mouse event.
export function showThinking(item: AssistantMessageComponent, run: number, open: boolean): boolean {
  const overrides = Reflect.get(item, "thinkingVisibilityOverrides");
  const message = Reflect.get(item, "lastMessage");
  const label = Reflect.get(item, "hiddenThinkingLabel");
  // With no collapsed label Pi omits entire runs, so visible order no longer gives a run ID.
  if (!(overrides instanceof Map) || !message || typeof label !== "string" || !label.trim()) {
    return false;
  }
  overrides.set(run, !open);
  item.updateContent(message);
  return true;
}

// Show new text in a user message component: its private `text`, then its private `rebuild()`
// (`user-message.ts:14,45`). Pi has no public setter.
export function setUserText(component: Component, text: string): boolean {
  const rebuild = Reflect.get(component, "rebuild");
  if (typeof Reflect.get(component, "text") !== "string" || typeof rebuild !== "function") {
    return false;
  }
  Reflect.set(component, "text", text);
  Reflect.apply(rebuild, component, []);
  return true;
}

// Append a `context_edit` entry: Pi's own append-only message edit, which every later request
// builds its context from (`session-manager.ts:1399`, `agent-session.ts:875-887`). The session
// manager has the method; the type extensions get leaves it out. Returns the new entry's id.
export function appendContextEdit(ctx: ExtensionContext, targetId: string,
  content: unknown): string | undefined {
  const manager = ctx.sessionManager;
  const append = Reflect.get(manager, "appendContextEdit");
  if (typeof append !== "function") return undefined;
  const id = Reflect.apply(append, manager, [targetId, { content }]);
  return typeof id === "string" ? id : undefined;
}
