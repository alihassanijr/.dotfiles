// Vim-pattern search over plain transcript text. No Pi runtime or terminal required.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TextDocument } from "../extensions/montifier/vim/motion.ts";
import {
  compileSearch, findMatches, stepMatch, TypedSearch, wordAt, wordPattern, WordSearch,
} from "../extensions/montifier/vim/search.ts";

function document(lines: readonly string[]): TextDocument {
  return { lineCount: lines.length, text: (row) => lines[row] ?? "" };
}

const Text = document(["foo food Foo", "barfoo foo"]);

function search(pattern: string, options = TypedSearch) {
  return findMatches(Text, compileSearch(pattern, options))
    .map(({ row, start, end }) => [row, start, end]);
}

test("Vim syntax: word bounds, very magic, ignorecase with smartcase", () => {
  assert.deepEqual(search("\\<foo\\>"), [[0, 0, 3], [0, 9, 12], [1, 7, 10]]);
  assert.deepEqual(search("Foo"), [[0, 9, 12]]);
  assert.deepEqual(search("\\vfo+d"), [[0, 4, 8]]);
  assert.deepEqual(search("^foo"), [[0, 0, 3]]);
  assert.deepEqual(search("foo$"), [[0, 9, 12], [1, 7, 10]]);
  assert.throws(() => compileSearch("\\(", TypedSearch), SyntaxError);
});

test("digits: collections, \\d and counted repeats", () => {
  const digits = document(["no digits here", "call 42 at 7"]);
  const find = (pattern: string) => findMatches(digits, compileSearch(pattern, TypedSearch))
    .map(({ row, start, end }) => [row, start, end]);
  assert.deepEqual(find("[0-9]"), [[1, 5, 6], [1, 6, 7], [1, 11, 12]]);
  assert.deepEqual(find("[0-9]\\+"), [[1, 5, 7], [1, 11, 12]]);
  assert.deepEqual(find("\\d\\+"), [[1, 5, 7], [1, 11, 12]]);
  assert.deepEqual(find("\\v\\d{2}"), [[1, 5, 7]]);
  assert.deepEqual(find("\\d\\{2}"), [[1, 5, 7]]);
});

test("\\zs and \\ze set where a match starts and ends", () => {
  assert.deepEqual(search("bar\\zsfoo"), [[1, 3, 6]]);
  assert.deepEqual(search("foo\\zed"), [[0, 4, 7]]);
  assert.deepEqual(search("\\vbar\\zsf(o)+\\ze "), [[1, 3, 6]]);
});

test("n and N step through matches and wrap around the ends", () => {
  const matches = findMatches(Text, compileSearch("\\<foo\\>", TypedSearch));
  assert.deepEqual(stepMatch(matches, { row: 0, col: 0 }, 1, 1),
    { match: { row: 0, start: 9, end: 12 }, wrapped: false });
  assert.deepEqual(stepMatch(matches, { row: 0, col: 0 }, 1, 2)?.match,
    { row: 1, start: 7, end: 10 });
  assert.deepEqual(stepMatch(matches, { row: 1, col: 7 }, 1, 1),
    { match: { row: 0, start: 0, end: 3 }, wrapped: true });
  assert.deepEqual(stepMatch(matches, { row: 0, col: 0 }, -1, 1),
    { match: { row: 1, start: 7, end: 10 }, wrapped: true });
  assert.equal(stepMatch([], { row: 0, col: 0 }, 1, 1), undefined);
});

test("* takes the keyword under or after the cursor, else the non-blank run", () => {
  assert.deepEqual(wordAt("foo.bar  baz", 1), { text: "foo", start: 0, keyword: true });
  assert.deepEqual(wordAt("foo.bar  baz", 3), { text: "bar", start: 4, keyword: true });
  assert.deepEqual(wordAt("héllo wörld", 7), { text: "wörld", start: 6, keyword: true });
  assert.deepEqual(wordAt("  ++ ", 0), { text: "++", start: 2, keyword: false });
  assert.equal(wordAt("   ", 0), undefined);
  const word = wordAt("foo food", 0)!;
  assert.deepEqual(findMatches(Text, compileSearch(wordPattern(word, true), WordSearch))
    .map(({ row, start }) => [row, start]), [[0, 0], [0, 9], [1, 7]]);
  // Uppercase does not make `*` case-sensitive; a literal backslash or dot stays literal.
  const odd = document(["a.b\\c axbxc"]);
  const literal = wordPattern({ text: "a.b\\c", start: 0, keyword: false }, true);
  assert.deepEqual(findMatches(odd, compileSearch(literal, WordSearch))
    .map(({ start, end }) => [start, end]), [[0, 5]]);
});
