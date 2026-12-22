// Only the body scrolls. The caller owns the decision keys, if any.
export class ReviewWindow {
  top = 0;
  visible = 0;
  private end = 0;

  get scrollable(): boolean { return this.visible > 0 && this.end > 0; }

  resize(width: number, height: number, lines: number, fixedRows: number): void {
    const atEnd = this.scrollable && this.top === this.end;
    const room = Math.floor(height / 2) - fixedRows;
    this.visible = width >= 32 ? Math.max(0, Math.min(room, lines)) : 0;
    this.end = Math.max(0, lines - this.visible);
    this.top = atEnd ? this.end : Math.min(this.top, this.end);
  }

  // Move by a number of lines, back when negative.
  move(lines: number): void {
    if (!this.visible) return;
    this.top = Math.max(0, Math.min(this.end, this.top + lines));
  }

  // One page forward (1) or back (-1).
  page(direction: 1 | -1): void {
    this.move(direction * this.visible);
  }
}
