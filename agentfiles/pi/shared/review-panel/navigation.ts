// Only the body scrolls. The caller owns the decision keys, if any.
export class ReviewWindow {
  top = 0;
  visible = 0;
  private end = 0;
  private prefix = false;

  get scrollable(): boolean { return this.visible > 0 && this.end > 0; }

  resize(width: number, height: number, lines: number, fixedRows: number): void {
    const atEnd = this.scrollable && this.top === this.end;
    const room = Math.floor(height / 2) - fixedRows;
    this.visible = width >= 32 ? Math.max(0, Math.min(room, lines)) : 0;
    this.end = Math.max(0, lines - this.visible);
    this.top = atEnd ? this.end : Math.min(this.top, this.end);
    if (!this.visible) this.prefix = false;
  }

  scroll(key: string): void {
    const previous = this.prefix;
    this.prefix = false;
    if (!this.visible) return;
    switch (key) {
      case "j": case "down": this.top++; break;
      case "k": case "up": this.top--; break;
      case "ctrl+d": this.top += Math.ceil(this.visible / 2); break;
      case "ctrl+u": this.top -= Math.ceil(this.visible / 2); break;
      case "ctrl+f": case "pageDown": this.top += this.visible; break;
      case "ctrl+b": case "pageUp": this.top -= this.visible; break;
      case "G": case "shift+g": this.top = this.end; break;
      case "g":
        if (previous) this.top = 0;
        else this.prefix = true;
        break;
    }
    this.top = Math.max(0, Math.min(this.end, this.top));
  }
}
