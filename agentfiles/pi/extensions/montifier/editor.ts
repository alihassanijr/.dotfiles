// Frame the native composer without slicing styled text or moving its terminal cursor marker.
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { type TuiMouseEvent, type TuiMouseEventResult, visibleWidth } from "@earendil-works/pi-tui";

const Gutter = "  ";
const Side = Gutter.length + 1; // Two outer cells and one rail.

// Heavy lines with square corners: many terminals draw box characters as shapes that ignore
// bold, so a heavy line is the bold look. Unicode has no heavy rounded corners.
const Heavy = (rule: string) => rule.replaceAll("─", "━");

// Pi loads each extension separately. montifier-prompt-management builds the composer from
// its own copy of this module, so share Montifier's frame and activity handlers across copies.
const ComposerSlot = Symbol.for("montifier.composer");
type Indicator = Parameters<CustomEditor["setWorkingStatusIndicator"]>[0];
export type ComposerActivity = NonNullable<Indicator>["kind"] | undefined;

interface ComposerHooks {
  frame(text: string): string;
  onActivity(activity: ComposerActivity): void;
  onFocus(focused: boolean): void;
  onInput(): void;
}
const hooks = globalThis as typeof globalThis & { [ComposerSlot]?: ComposerHooks };

export function setComposerHooks(value: ComposerHooks | undefined): void {
  hooks[ComposerSlot] = value;
}

export class MontifierEditor extends CustomEditor {
  private framed = false;
  private bottomRule = "";
  // Pi's dialogs in the composer slot (permission prompts, Vim mode) save the composer's text
  // when they open and set it back when they close (interactive-mode.ts:3208,3221). Text set
  // while one is open, such as what Ctrl+G's external editor returns, would be lost. The text
  // from when the composer lost focus, and the newer text set since, so the newer one wins.
  private textAtHide: string | undefined;
  private hiddenEdit: string | undefined;

  constructor(...args: ConstructorParameters<typeof CustomEditor>) {
    super(...args);
    let isFocused = this.focused;
    Object.defineProperty(this, "focused", {
      configurable: true,
      enumerable: true,
      get: () => isFocused,
      set: (value: boolean) => {
        if (isFocused && !value && this.hiddenEdit === undefined) {
          this.textAtHide = this.getExpandedText();
        }
        isFocused = value;
        hooks[ComposerSlot]?.onFocus(value);
      },
    });
    // Pi assigns borderColor on every thinking-level or bash-mode change. Keep its latest value
    // only for when Montifier sets no frame style.
    let assigned = this.borderColor;
    Object.defineProperty(this, "borderColor", {
      configurable: true,
      enumerable: true,
      get: () => hooks[ComposerSlot]?.frame ?? assigned,
      set: (value: (text: string) => string) => { assigned = value; },
    });
  }

  override setText(text: string): void {
    let next = text;
    if (this.hiddenEdit !== undefined && text === this.textAtHide) {
      // A dialog closing puts back the text from before it opened: keep the newer one. Another
      // dialog may still be open and do the same, so forget it only once back in focus.
      next = this.hiddenEdit;
      if (this.focused) this.forgetHiddenEdit();
    } else if (!this.focused) {
      this.hiddenEdit = text === this.textAtHide ? undefined : text;
    } else {
      this.forgetHiddenEdit();
    }
    super.setText(next);
  }

  // Pi sends all four statuses through this slot. An empty frame list stops the loader's
  // animation but leaves its message, cancellation hint and separate retry countdown intact.
  override setWorkingStatusIndicator(indicator: Indicator): void {
    super.setWorkingStatusIndicator(indicator);
    hooks[ComposerSlot]?.onActivity(indicator?.kind);
    indicator?.setIndicator({ frames: [] });
  }

  override handleInput(data: string): void {
    hooks[ComposerSlot]?.onInput();
    this.forgetHiddenEdit();
    super.handleInput(data);
  }

  private forgetHiddenEdit(): void {
    this.textAtHide = undefined;
    this.hiddenEdit = undefined;
  }

  protected editorWidth(width: number): number { return width < 12 ? width : width - 2 * Side; }

  override render(width: number): string[] {
    const inner = this.editorWidth(width);
    this.framed = inner !== width;
    const rows = super.render(inner);
    if (!this.framed) return rows;

    // The framed bottom rule spans the outer width; text and completion rows use only `inner`.
    // Completion rows follow the rule: align them with the editor, but leave them outside the box.
    const bottom = rows.indexOf(this.bottomRule, 1);
    const rail = this.borderColor("┃");
    for (let index = 1; index < bottom; index++) {
      const row = rows[index]!;
      const gap = " ".repeat(Math.max(0, inner - visibleWidth(row)));
      rows[index] = Gutter + rail + row + gap + rail + Gutter;
    }
    for (let index = bottom + 1; index < rows.length; index++) {
      rows[index] = " ".repeat(Side) + rows[index];
    }
    return rows;
  }

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const width = this.editorWidth(event.width);
    if (width === event.width) return super.handleMouse(event);
    if (event.x < Side || event.x >= Side + width) return undefined;
    return super.handleMouse({ ...event, x: event.x - Side, width });
  }

  protected override renderTopBorder(width: number, linesAbove: number): string {
    const rule = Heavy(super.renderTopBorder(width, linesAbove));
    return this.framed ? Gutter + this.borderColor("┏") + rule + this.borderColor("┓") + Gutter : rule;
  }

  protected override renderBottomBorder(width: number, linesBelow: number): string {
    const rule = Heavy(super.renderBottomBorder(width, linesBelow));
    this.bottomRule = this.framed ? Gutter + this.borderColor("┗") + rule + this.borderColor("┛") + Gutter : rule;
    return this.bottomRule;
  }
}
