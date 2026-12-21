// Pure helpers for Vim mode: the text of a transcript row without Montifier's frame, the editable
// text of a message, and the undo history of message edits. No Pi imports.

// Box-drawing glyphs Montifier frames messages and tool calls with (`shared/review-panel/panel.ts`).
const RuleGlyphs = /[╭╮╰╯─]/g;
const RuleStart = new Set(["╭", "╰", "─"]);
const Side = "│";

// A row's plain text with the frame replaced by spaces, so columns stay where they are drawn:
// rules (`╭─ title ─╮`, an answer's `─ ─ ─`) keep only their title, side borders become blanks.
export function blankFrame(text: string): string {
  const first = text.search(/\S/);
  if (first < 0) return text;
  if (RuleStart.has(text[first])) return text.replace(RuleGlyphs, " ");
  // The regular-mode user rail has two outer spaces and no matching right border.
  if (text.startsWith("  ▏")) return "   " + text.slice(3);
  if (text[first] !== Side) return text;
  let blanked = text.slice(0, first) + " " + text.slice(first + 1);
  const last = blanked.search(/\S\s*$/);
  if (last > first && blanked[last] === Side) {
    blanked = blanked.slice(0, last) + " " + blanked.slice(last + 1);
  }
  return blanked;
}

// The shapes of message content this mode edits: a string, or parts of which only text is edited.
export interface TextPart {
  type: "text";
  text: string;
}
export type Part = TextPart | { type: string; [key: string]: unknown };
export type Content = string | readonly Part[];

function isText(part: Part): part is TextPart {
  return part.type === "text" && typeof (part as TextPart).text === "string";
}

// The text a user edits: the string, or every text part, a blank line between them.
export function contentText(content: Content): string {
  if (typeof content === "string") return content;
  return content.filter(isText).map((part) => part.text).join("\n\n");
}

// `content` with its text replaced. Other parts (images, thinking, tool calls) stay where they
// are: an answer's tool calls must keep their results. The new text goes where the first text
// part was, or after the other parts when there was none.
export function replaceText(content: Content, text: string): Content {
  if (typeof content === "string") return text;
  const first = content.findIndex(isText);
  const kept = content.filter((part) => !isText(part));
  const replacement: TextPart = { type: "text", text };
  if (first < 0) return [...kept, replacement];
  const before = content.slice(0, first).filter((part) => !isText(part));
  return [...before, replacement, ...kept.slice(before.length)];
}

// One saved edit: the message and its content before and after.
export interface EditRecord {
  targetId: string;
  before: Content;
  after: Content;
}

export interface HistoryState {
  undo: EditRecord[];
  redo: EditRecord[];
}

// Edits kept for `u`; older ones drop off.
export const HistoryLimit = 100;

export class EditHistory {
  undo: EditRecord[];
  redo: EditRecord[];

  constructor(state?: Partial<HistoryState>) {
    this.undo = Array.isArray(state?.undo) ? state.undo.slice(-HistoryLimit) : [];
    this.redo = Array.isArray(state?.redo) ? state.redo.slice(-HistoryLimit) : [];
  }

  // A new edit clears what could be redone, as in Vim.
  record(edit: EditRecord): void {
    this.undo.push(edit);
    if (this.undo.length > HistoryLimit) this.undo.shift();
    this.redo = [];
  }

  // The edit to reverse, moved to the redo list.
  takeUndo(): EditRecord | undefined {
    const edit = this.undo.pop();
    if (edit) this.redo.push(edit);
    return edit;
  }

  takeRedo(): EditRecord | undefined {
    const edit = this.redo.pop();
    if (edit) this.undo.push(edit);
    return edit;
  }

  // Put a taken edit back where it came from, when applying it failed.
  restoreUndo(): void {
    const edit = this.redo.pop();
    if (edit) this.undo.push(edit);
  }

  restoreRedo(): void {
    const edit = this.undo.pop();
    if (edit) this.redo.push(edit);
  }

  toJSON(): HistoryState & { version: 1 } {
    return { version: 1, undo: this.undo, redo: this.redo };
  }
}
