// Vim key sequences for Montifier's transcript mode. No Pi runtime or terminal required.
import assert from "node:assert/strict";
import { test } from "node:test";
import { VimKeys } from "../extensions/montifier/vim/keys.ts";

test("counts, gg and G, and a zero that is a motion or a digit", () => {
  const keys = new VimKeys();
  assert.deepEqual(keys.press("j"), { kind: "motion", motion: "down", count: undefined });
  assert.equal(keys.press("1"), undefined);
  assert.equal(keys.press("2"), undefined);
  assert.equal(keys.pending, "12");
  assert.deepEqual(keys.press("j"), { kind: "motion", motion: "down", count: 12 });
  assert.deepEqual(keys.press("0"), { kind: "motion", motion: "lineStart", count: undefined });
  keys.press("1");
  keys.press("0");
  assert.deepEqual(keys.press("G"), { kind: "motion", motion: "bottom", count: 10 });
  keys.press("3");
  keys.press("g");
  assert.equal(keys.pending, "3g");
  assert.deepEqual(keys.press("g"), { kind: "motion", motion: "top", count: 3 });
  assert.deepEqual(keys.press("ctrl+d"), { kind: "motion", motion: "halfDown", count: undefined });
  assert.deepEqual(keys.press("J"), { kind: "motion", motion: "nextBlock", count: undefined });
});

test("search keys and word searches", () => {
  const keys = new VimKeys();
  assert.deepEqual(keys.press("/"), { kind: "search", direction: 1 });
  assert.deepEqual(keys.press("?"), { kind: "search", direction: -1 });
  keys.press("2");
  assert.deepEqual(keys.press("N"), { kind: "repeatSearch", reverse: true, count: 2 });
  assert.deepEqual(keys.press("#"), { kind: "searchWord", direction: -1, whole: true, count: 1 });
  keys.press("g");
  assert.deepEqual(keys.press("*"), { kind: "searchWord", direction: 1, whole: false, count: 1 });
});

test("escape drops a pending sequence before it leaves; unknown keys do nothing", () => {
  const keys = new VimKeys();
  keys.press("5");
  keys.press("g");
  assert.equal(keys.press("escape"), undefined);
  assert.equal(keys.pending, "");
  assert.deepEqual(keys.press("escape"), { kind: "exit" });
  keys.press("g");
  assert.equal(keys.press("x"), undefined);
  assert.equal(keys.pending, "");
  assert.equal(keys.press("x"), undefined);
  assert.deepEqual(keys.press("q"), { kind: "exit" });
  assert.deepEqual(keys.press("i"), { kind: "insert" });
});

test("box folds are two-key commands; cancelling the prefix preserves ordinary M", () => {
  const keys = new VimKeys();
  assert.equal(keys.press("z"), undefined);
  assert.equal(keys.pending, "z");
  assert.deepEqual(keys.press("M"), { kind: "fold", open: false });
  keys.press("z");
  assert.deepEqual(keys.press("R"), { kind: "fold", open: true });
  keys.press("z");
  assert.equal(keys.press("escape"), undefined);
  assert.deepEqual(keys.press("M"), { kind: "motion", motion: "screenMiddle", count: undefined });
});

test("selection, yank and undo keys", () => {
  const keys = new VimKeys();
  assert.deepEqual(keys.press("V"), { kind: "visual", line: true });
  assert.deepEqual(keys.press("ctrl+v"), { kind: "visualBlock" });
  keys.press("3");
  assert.equal(keys.press("y"), undefined);
  assert.equal(keys.pending, "3y");
  assert.deepEqual(keys.press("y"), { kind: "yankLines", count: 3 });
  keys.press("y");
  assert.equal(keys.press("j"), undefined);
  assert.deepEqual(keys.press("u"), { kind: "undo", count: 1 });
  keys.press("2");
  assert.deepEqual(keys.press("ctrl+r"), { kind: "redo", count: 2 });
});
