// The transcript cursor and the window over it: Vim motions on plain text lines. Columns are
// UTF-16 offsets into a line's text; the caller converts them to screen columns. No Pi imports.

import type { Motion } from "./keys.ts";

export interface Point {
  row: number;
  col: number;
}

export interface Cursor extends Point {
  // The column `j` and `k` aim for, kept across shorter lines (Vim's curswant).
  want: number;
}

export interface TextDocument {
  readonly lineCount: number;
  // Plain text of a row: no escape sequences, frame glyphs replaced by spaces.
  text(row: number): string;
}

// A message, or one tool call: `row` is where `J` and `K` land, `end` is exclusive.
export interface Block {
  row: number;
  end: number;
}

export interface Viewport {
  top: number;
  height: number;
}

// Rows kept visible above and below the cursor, as `set scrolloff=5` in the user's vimrc.
export const ScrollOff = 5;

type CharClass = 0 | 1 | 2;
const Blank: CharClass = 0;
const Punctuation: CharClass = 1;
const Keyword: CharClass = 2;

const KeywordChar = /[\p{L}\p{N}_]/u;

function charClass(char: string | undefined, big: boolean): CharClass {
  if (char === undefined || /\s/.test(char)) return Blank;
  if (big) return Punctuation;
  return KeywordChar.test(char) ? Keyword : Punctuation;
}

// Start offsets of each code point; a cursor never sits inside a surrogate pair.
function charStarts(text: string): number[] {
  const starts: number[] = [];
  for (let offset = 0; offset < text.length;) {
    starts.push(offset);
    offset += text.codePointAt(offset)! > 0xffff ? 2 : 1;
  }
  return starts;
}

function charAt(text: string, offset: number): string | undefined {
  const code = text.codePointAt(offset);
  return code === undefined ? undefined : String.fromCodePoint(code);
}

// The last column a normal-mode cursor may sit on: the start of the last character.
function lastCol(text: string): number {
  const starts = charStarts(text.trimEnd());
  return starts.at(-1) ?? 0;
}

export function firstNonBlank(text: string): number {
  const found = text.search(/\S/);
  return found < 0 ? 0 : found;
}

function clampRow(row: number, document: TextDocument): number {
  return Math.max(0, Math.min(document.lineCount - 1, row));
}

// The nearest character start at or before `col`, inside the line.
function snapCol(text: string, col: number): number {
  const limit = Math.min(col, lastCol(text));
  let snapped = 0;
  for (const start of charStarts(text)) {
    if (start > limit) break;
    snapped = start;
  }
  return snapped;
}

function at(row: number, col: number, document: TextDocument, keepWant?: number): Cursor {
  const clamped = clampRow(row, document);
  const snapped = snapCol(document.text(clamped), col);
  return { row: clamped, col: snapped, want: keepWant ?? snapped };
}

function onFirstNonBlank(row: number, document: TextDocument): Cursor {
  const clamped = clampRow(row, document);
  return at(clamped, firstNonBlank(document.text(clamped)), document);
}

// A position in the transcript read as one stream of characters, line breaks as blanks.
interface Position {
  row: number;
  col: number;
}

function nextPosition(position: Position, document: TextDocument): Position | undefined {
  const text = document.text(position.row);
  if (position.col < text.length) {
    const step = text.codePointAt(position.col)! > 0xffff ? 2 : 1;
    return { row: position.row, col: position.col + step };
  }
  if (position.row + 1 >= document.lineCount) return undefined;
  return { row: position.row + 1, col: 0 };
}

function previousPosition(position: Position, document: TextDocument): Position | undefined {
  if (position.col > 0) {
    const text = document.text(position.row);
    const starts = charStarts(text);
    const before = starts.filter((start) => start < position.col).at(-1) ?? 0;
    return { row: position.row, col: before };
  }
  if (position.row === 0) return undefined;
  const row = position.row - 1;
  // The end of the previous line: the line break, read as a blank.
  return { row, col: document.text(row).length };
}

function classAt(position: Position, document: TextDocument, big: boolean): CharClass {
  const text = document.text(position.row);
  // An empty line is a word of its own in Vim; it stops `w` and `b`. A line of spaces is not.
  if (text === "" && position.col === 0) return Punctuation;
  return charClass(charAt(text, position.col), big);
}

function wordForward(from: Point, document: TextDocument, big: boolean): Point {
  let position: Position | undefined = from;
  const start = classAt(from, document, big);
  // Skip the rest of the current word, then any blanks.
  while (position && start !== Blank && classAt(position, document, big) === start) {
    const next = nextPosition(position, document);
    if (!next || next.row !== position.row) {
      position = next;
      break;
    }
    position = next;
  }
  while (position && classAt(position, document, big) === Blank) {
    position = nextPosition(position, document);
  }
  const last = document.lineCount - 1;
  return position ?? { row: last, col: lastCol(document.text(last)) };
}

function wordBackward(from: Point, document: TextDocument, big: boolean): Point {
  let position = previousPosition(from, document);
  while (position && classAt(position, document, big) === Blank) {
    position = previousPosition(position, document);
  }
  if (!position) return { row: 0, col: 0 };
  const word = classAt(position, document, big);
  for (;;) {
    const previous = previousPosition(position, document);
    if (!previous || previous.row !== position.row || classAt(previous, document, big) !== word) {
      return position;
    }
    position = previous;
  }
}

function wordEnd(from: Point, document: TextDocument, big: boolean): Point {
  let position = nextPosition(from, document);
  while (position && classAt(position, document, big) === Blank) {
    position = nextPosition(position, document);
  }
  if (!position) return from;
  const word = classAt(position, document, big);
  for (;;) {
    const next = nextPosition(position, document);
    if (!next || next.row !== position.row || classAt(next, document, big) !== word) {
      return position;
    }
    position = next;
  }
}

// The block `J` (1) or `K` (-1) lands on. `K` inside a block goes to its first row first, as
// Vim's `[[` does; at that row it goes to the block before.
export function blockTarget(row: number, blocks: readonly Block[], direction: 1 | -1,
  count: number): number | undefined {
  let target: number | undefined;
  let current = row;
  for (let step = 0; step < count; step++) {
    const found = direction > 0 ?
      blocks.find((block) => block.row > current) :
      blocks.findLast((block) => block.row < current);
    if (!found) break;
    target = current = found.row;
  }
  return target;
}

// The top row that shows `row` with `ScrollOff` rows around it where the transcript allows.
export function follow(row: number, view: Viewport, lineCount: number): number {
  const margin = Math.min(ScrollOff, Math.floor((view.height - 1) / 2));
  const maxTop = Math.max(0, lineCount - view.height);
  let top = view.top;
  if (row < top + margin) top = row - margin;
  else if (row > top + view.height - 1 - margin) top = row - view.height + 1 + margin;
  return Math.max(0, Math.min(maxTop, top));
}

export interface MotionResult {
  cursor: Cursor;
  top: number;
}

// Where `motion` takes the cursor and the window. `count` is what was typed, if anything.
export function applyMotion(motion: Motion, count: number | undefined, cursor: Cursor,
  view: Viewport, document: TextDocument, blocks: () => readonly Block[]): MotionResult {
  const times = count ?? 1;
  const lines = document.lineCount;
  const maxTop = Math.max(0, lines - view.height);
  const margin = Math.min(ScrollOff, Math.floor((view.height - 1) / 2));
  const result = (next: Cursor, top = view.top): MotionResult =>
    ({ cursor: next, top: follow(next.row, { top, height: view.height }, lines) });
  // Scrolling keys move the window; the cursor then stays inside it, `ScrollOff` rows from its
  // edges except at the ends of the transcript, as in Vim.
  const intoView = (row: number, top: number): number => {
    const low = top === 0 ? 0 : top + margin;
    const high = top >= maxTop ? lines - 1 : top + view.height - 1 - margin;
    return Math.max(low, Math.min(high, row));
  };

  switch (motion) {
    case "down":
    case "up": {
      const delta = motion === "down" ? times : -times;
      return result(at(cursor.row + delta, cursor.want, document, cursor.want));
    }
    case "left":
    case "right": {
      const text = document.text(cursor.row);
      const starts = charStarts(text);
      const index = Math.max(0, starts.findIndex((start) => start >= cursor.col));
      const moved = starts[Math.max(0, Math.min(starts.length - 1,
        index + (motion === "right" ? times : -times)))] ?? 0;
      return result(at(cursor.row, moved, document));
    }
    case "halfDown":
    case "halfUp": {
      // Vim scrolls the window and the cursor by the same amount; a count sets the amount.
      const amount = (count ?? Math.max(1, Math.floor(view.height / 2))) *
        (motion === "halfDown" ? 1 : -1);
      const top = Math.max(0, Math.min(maxTop, view.top + amount));
      const row = intoView(cursor.row + amount, top);
      return result(at(row, cursor.want, document, cursor.want), top);
    }
    case "pageDown":
    case "pageUp": {
      // Two rows of the old page stay in view, as in Vim.
      const step = Math.max(1, view.height - 2) * times * (motion === "pageDown" ? 1 : -1);
      const top = Math.max(0, Math.min(maxTop, view.top + step));
      // The cursor goes to the first (or last) row of the new page; at the end of the transcript,
      // where the window cannot move, to the first (or last) row.
      const row = top === view.top ?
        (motion === "pageDown" ? lines - 1 : 0) :
        intoView(motion === "pageDown" ? top : top + view.height - 1, top);
      return result(at(row, cursor.want, document, cursor.want), top);
    }
    case "top":
      return result(onFirstNonBlank(count === undefined ? 0 : count - 1, document));
    case "bottom":
      return result(onFirstNonBlank(count === undefined ? lines - 1 : count - 1, document));
    case "screenTop":
    case "screenMiddle":
    case "screenBottom": {
      const last = Math.min(lines - 1, view.top + view.height - 1);
      const row = motion === "screenTop" ?
        Math.min(last, view.top + Math.max(times - 1, view.top === 0 ? 0 : margin)) :
        motion === "screenBottom" ?
          Math.max(view.top, last - Math.max(times - 1, last === lines - 1 ? 0 : margin)) :
          Math.floor((view.top + last) / 2);
      return result(onFirstNonBlank(row, document));
    }
    case "lineStart":
      return result(at(cursor.row, 0, document));
    case "lineEnd": {
      const text = document.text(cursor.row);
      // `$` keeps aiming at the end of each line `j` and `k` reach.
      return result({ ...at(cursor.row, lastCol(text), document), want: Number.MAX_SAFE_INTEGER });
    }
    case "firstNonBlank":
      return result(onFirstNonBlank(cursor.row, document));
    case "wordForward":
    case "bigWordForward":
    case "wordBackward":
    case "bigWordBackward":
    case "wordEnd":
    case "bigWordEnd": {
      const big = motion.startsWith("big");
      const step = motion.endsWith("Forward") ? wordForward :
        motion.endsWith("Backward") ? wordBackward : wordEnd;
      let point: Point = cursor;
      for (let index = 0; index < times; index++) point = step(point, document, big);
      return result(at(point.row, point.col, document));
    }
    case "nextBlock":
    case "previousBlock": {
      const row = blockTarget(cursor.row, blocks(), motion === "nextBlock" ? 1 : -1, times);
      return row === undefined ? result(cursor) : result(onFirstNonBlank(row, document));
    }
  }
}
