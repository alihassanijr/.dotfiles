// Vim motions over plain transcript text. No Pi runtime or terminal required.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyMotion, type Block, type Cursor, type TextDocument,
} from "../extensions/montifier/vim/motion.ts";

function document(lines: readonly string[]): TextDocument {
  return { lineCount: lines.length, text: (row) => lines[row] ?? "" };
}

function cursor(row: number, col: number): Cursor {
  return { row, col, want: col };
}

const NoBlocks = (): Block[] => [];

test("j and k keep the wanted column across shorter lines; $ keeps aiming at line ends", () => {
  const text = document(["hello world", "hi", "another line"]);
  const view = { top: 0, height: 10 };
  let at = applyMotion("down", undefined, cursor(0, 8), view, text, NoBlocks).cursor;
  assert.deepEqual(at, { row: 1, col: 1, want: 8 });
  at = applyMotion("down", undefined, at, view, text, NoBlocks).cursor;
  assert.deepEqual(at, { row: 2, col: 8, want: 8 });
  at = applyMotion("lineEnd", undefined, cursor(0, 0), view, text, NoBlocks).cursor;
  assert.equal(at.col, 10);
  at = applyMotion("down", undefined, at, view, text, NoBlocks).cursor;
  assert.equal(at.col, 1);
  at = applyMotion("up", 5, at, view, text, NoBlocks).cursor;
  assert.deepEqual([at.row, at.col], [0, 10]);
});

test("half and full pages move window and cursor; gg, G and a count jump", () => {
  const text = document(Array.from({ length: 100 }, (_, row) => `line ${row}`));
  const height = 20;
  let state = applyMotion("halfDown", undefined, cursor(0, 0), { top: 0, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [10, 15]);
  state = applyMotion("halfUp", undefined, state.cursor, { top: state.top, height }, text,
    NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [0, 5]);
  state = applyMotion("pageDown", undefined, cursor(0, 0), { top: 0, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [18, 23]);
  state = applyMotion("pageUp", undefined, state.cursor, { top: state.top, height }, text,
    NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [0, 14]);
  state = applyMotion("bottom", undefined, cursor(0, 0), { top: 0, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [80, 99]);
  state = applyMotion("top", undefined, state.cursor, { top: state.top, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [0, 0]);
  state = applyMotion("bottom", 50, cursor(0, 0), { top: 0, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [35, 49]);
  // At the end, where the window cannot move, a page key takes the cursor to the last row.
  state = applyMotion("pageDown", undefined, cursor(85, 0), { top: 80, height }, text, NoBlocks);
  assert.deepEqual([state.top, state.cursor.row], [80, 99]);
});

test("J and K go by block; K inside a block goes to its first row first", () => {
  const text = document(Array.from({ length: 20 }, (_, row) => `  row ${row}`));
  const blocks = (): Block[] => [{ row: 0, end: 5 }, { row: 5, end: 12 }, { row: 12, end: 20 }];
  const view = { top: 0, height: 30 };
  const move = (motion: "nextBlock" | "previousBlock", from: number, count?: number) =>
    applyMotion(motion, count, cursor(from, 0), view, text, blocks).cursor;
  assert.deepEqual(move("previousBlock", 7), { row: 5, col: 2, want: 2 });
  assert.equal(move("previousBlock", 5).row, 0);
  assert.equal(move("nextBlock", 0).row, 5);
  assert.equal(move("nextBlock", 0, 2).row, 12);
  assert.equal(move("nextBlock", 12).row, 12);
});

test("w, b and e stop at punctuation and empty lines; W skips punctuation", () => {
  const text = document(["foo.bar  baz", "", "qux"]);
  const view = { top: 0, height: 10 };
  const move = (motion: Parameters<typeof applyMotion>[0], row: number, col: number) => {
    const { cursor: at } = applyMotion(motion, undefined, cursor(row, col), view, text, NoBlocks);
    return [at.row, at.col];
  };
  assert.deepEqual(move("wordForward", 0, 0), [0, 3]);
  assert.deepEqual(move("wordForward", 0, 3), [0, 4]);
  assert.deepEqual(move("wordForward", 0, 4), [0, 9]);
  assert.deepEqual(move("wordForward", 0, 9), [1, 0]);
  assert.deepEqual(move("wordForward", 1, 0), [2, 0]);
  assert.deepEqual(move("wordBackward", 2, 0), [1, 0]);
  assert.deepEqual(move("wordBackward", 1, 0), [0, 9]);
  assert.deepEqual(move("wordEnd", 0, 0), [0, 2]);
  assert.deepEqual(move("wordEnd", 0, 2), [0, 3]);
  assert.deepEqual(move("bigWordForward", 0, 0), [0, 9]);
});
