// Save and restore drafts, and browse submitted inputs with Up/Down. A typed prefix filters
// single-line history.
import type { ExtensionAPI, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, type TUI, visibleWidth } from "@earendil-works/pi-tui";
import { MontifierEditor } from "../montifier/editor.ts";
import { HistoryCursor } from "./recall.ts";
import { registerSavedPrompts } from "./saved.ts";

const EditorSurface = Symbol.for("pi-plugins.editor-surface.v1");

class PrefixEditor extends MontifierEditor {
  // Let pi-history-search recognize the focused main editor even if Pi recreated it.
  readonly [EditorSurface] = "main";
  private readonly keys: KeybindingsManager;
  private readonly recallCursor: HistoryCursor;
  private columns = 0;

  constructor(tui: TUI, theme: EditorTheme, keys: KeybindingsManager, recent: string[]) {
    super(tui, theme, keys, { embedWorkingStatus: true });
    this.keys = keys;
    this.recallCursor = new HistoryCursor(recent);
  }

  override render(width: number): string[] {
    this.columns = this.editorWidth(width) - Math.max(1, 2 * this.getPaddingX());
    return super.render(width);
  }

  override addToHistory(text: string): void {
    super.addToHistory(text);
    this.recallCursor.remember(text);
  }

  override setText(text: string): void {
    this.recallCursor.reset();
    super.setText(text);
  }

  override handleInput(data: string): void {
    const older = this.keys.matches(data, "tui.editor.cursorUp");
    const newer = this.keys.matches(data, "tui.editor.cursorDown");
    if (this.focused && (older || newer) && this.recall(data, older)) return;
    this.recallCursor.reset();
    super.handleInput(data);
  }

  private recall(data: string, older: boolean): boolean {
    const text = this.getText();
    const cursor = this.getCursor();
    const lastBreak = text.lastIndexOf("\n");
    if (cursor.col !== text.length - lastBreak - 1) return false;
    if (cursor.line !== (lastBreak < 0 ? 0 : this.getLines().length - 1)) return false;
    const value = this.recallCursor.move(text, older, () =>
      lastBreak < 0 && visibleWidth(text) < this.columns &&
      this.getExpandedText() === text && // Keep collapsed pastes intact.
      (!this.isShowingAutocomplete() || text.startsWith("/")));
    if (value === undefined) return false; // No history match: leave autocomplete/cursor keys native.
    if (this.onExtensionShortcut?.(data)) {
      this.recallCursor.reset();
      return true;
    }
    // Pi's setText cancels even an in-flight completion and does not submit the replacement.
    super.setText(value);
    return true;
  }
}

export default function promptManagement(pi: ExtensionAPI): void {
  registerSavedPrompts(pi);
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    if (ctx.ui.getEditorComponent()) {
      ctx.ui.notify("Up/Down recall skipped: another extension owns the editor.", "warning");
      return;
    }
    const recent: string[] = [];
    ctx.ui.setEditorComponent((tui, theme, keys) => new PrefixEditor(tui, theme, keys, recent));
  });
}
