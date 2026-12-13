import { ReviewWindow } from "../../shared/review-panel/navigation.ts";
import type { Decision } from "./approval.ts";

// Keep movement and selection independent of Pi so small/resized panes can be tested offline.
export class PreviewNavigation extends ReviewWindow {
  readonly choices: Decision[];
  selected = 0;

  constructor(allowSession: boolean) {
    super();
    this.choices = allowSession ? ["no", "once", "session"] : ["no", "once"];
  }

  override resize(width: number, height: number, lines: number, fixedRows = 5): void {
    // Three shared rows (question, destination, position), plus choices and keys.
    super.resize(width, height, lines, fixedRows);
    if (!this.visible) this.selected = 0;
  }

  key(key: string): Decision | undefined {
    if (key === "escape" || key === "ctrl+c") return "no";
    if (!this.visible) return;
    this.scroll(key);
    switch (key) {
      case "enter": return this.choices[this.selected];
      case "left": this.selected = Math.max(0, this.selected - 1); break;
      case "right": this.selected = Math.min(this.choices.length - 1, this.selected + 1); break;
    }
  }
}
