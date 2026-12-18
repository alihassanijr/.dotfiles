// The search line's text field: cursor moves and deletions. No Pi runtime required.
import assert from "node:assert/strict";
import { test } from "node:test";
import { editLine, insert, type Line } from "../extensions/montifier/vim/line.ts";

function apply(line: Line, ...keys: string[]): Line {
  return keys.reduce((current, key) => editLine(current, key) ?? current, line);
}

test("arrows, word jumps and line ends move the cursor; typing goes where it is", () => {
  const line: Line = { text: "foo bar baz", at: 11 };
  assert.equal(apply(line, "left").at, 10);
  assert.equal(apply(line, "alt+left").at, 8);
  assert.equal(apply(line, "alt+left", "alt+left").at, 4);
  assert.equal(apply(line, "ctrl+a").at, 0);
  assert.equal(apply(line, "ctrl+a", "alt+right").at, 3);
  assert.equal(apply(line, "ctrl+a", "ctrl+e").at, 11);
  assert.equal(apply(line, "right").at, 11);
  assert.deepEqual(insert(apply(line, "ctrl+a"), "x"), { text: "xfoo bar baz", at: 1 });
  assert.equal(editLine(line, "up"), undefined);
});

test("deleting at the cursor, by character, word and to either end", () => {
  const line: Line = { text: "foo bar baz", at: 7 };
  assert.deepEqual(apply(line, "backspace"), { text: "foo ba baz", at: 6 });
  assert.deepEqual(apply(line, "delete"), { text: "foo barbaz", at: 7 });
  assert.deepEqual(apply(line, "ctrl+w"), { text: "foo  baz", at: 4 });
  assert.deepEqual(apply(line, "ctrl+u"), { text: " baz", at: 0 });
  assert.deepEqual(apply(line, "ctrl+k"), { text: "foo bar", at: 7 });
  const emoji: Line = { text: "a😀b", at: 3 };
  assert.deepEqual(apply(emoji, "left"), { text: "a😀b", at: 1 });
  assert.deepEqual(apply(emoji, "backspace"), { text: "ab", at: 1 });
});
