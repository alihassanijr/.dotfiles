// Every place Vim mode reaches past Pi's public API, in one file. Each read checks the shape it
// finds and returns undefined (or false) when it does not match, so a Pi upgrade that moves these
// turns the feature off instead of breaking Pi. Checked against Pi 1.10.0.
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
