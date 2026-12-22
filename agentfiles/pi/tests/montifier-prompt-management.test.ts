// Offline history regressions. No Pi instance or saved sessions are needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HistoryCursor } from "../extensions/montifier-prompt-management/recall.ts";

const prefixAllowed = () => true;
const notAPrefix = () => false;

test("type, clear the draft, then Up recalls the latest full input", () => {
  const cursor = new HistoryCursor([]);
  cursor.remember("/project dotfiles");
  cursor.remember("first line\nsecond line");
  assert.equal(cursor.move("/pro", true, prefixAllowed), "/project dotfiles");
  cursor.reset(); // Editing/backspacing exits that search.
  assert.equal(cursor.move("", true, notAPrefix), "first line\nsecond line");
  assert.equal(cursor.move("first line\nsecond line", true, notAPrefix), "/project dotfiles");
  assert.equal(cursor.move("/project dotfiles", false, notAPrefix), "first line\nsecond line");
  assert.equal(cursor.move("first line\nsecond line", false, notAPrefix), "");
});

test("seeded inputs remain available to a replacement editor without stale search state", () => {
  const recent: string[] = [];
  const seeded = new HistoryCursor(recent);
  // Model successive addToHistory calls, including a multiline user message.
  for (const prompt of ["/project one", "/project one\ncontinued", "/project two"]) seeded.remember(prompt);
  assert.equal(seeded.move("/pro", true, prefixAllowed), "/project two");
  const restored = new HistoryCursor(recent);
  assert.equal(restored.move("", false, notAPrefix), undefined);
  assert.equal(restored.move("/pro", true, prefixAllowed), "/project two");
  assert.equal(restored.move("/project two", true, prefixAllowed), "/project one");
  assert.equal(restored.move("/project one", false, prefixAllowed), "/project two");
  assert.equal(restored.move("/project two", false, prefixAllowed), "/pro");
  assert.equal(restored.move("unmatched", true, prefixAllowed), undefined);
});
