// Frame the native composer without slicing styled text or moving its terminal cursor marker.
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { type TuiMouseEvent, type TuiMouseEventResult, visibleWidth } from "@earendil-works/pi-tui";

const Gutter = "  ";
const Side = Gutter.length + 1; // Two outer cells and one rail.

export class MontifierEditor extends CustomEditor {
  private framed = false;
  private bottomRule = "";

  protected editorWidth(width: number): number { return width < 12 ? width : width - 2 * Side; }

  override render(width: number): string[] {
    const inner = this.editorWidth(width);
    this.framed = inner !== width;
    const rows = super.render(inner);
    if (!this.framed) return rows;

    // The framed bottom rule spans the outer width; text and completion rows use only `inner`.
    // Completion rows follow the rule: align them with the editor, but leave them outside the box.
    const bottom = rows.indexOf(this.bottomRule, 1);
    const rail = this.borderColor("│");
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
    const rule = super.renderTopBorder(width, linesAbove);
    return this.framed ? Gutter + this.borderColor("╭") + rule + this.borderColor("╮") + Gutter : rule;
  }

  protected override renderBottomBorder(width: number, linesBelow: number): string {
    const rule = super.renderBottomBorder(width, linesBelow);
    this.bottomRule = this.framed ? Gutter + this.borderColor("╰") + rule + this.borderColor("╯") + Gutter : rule;
    return this.bottomRule;
  }
}
