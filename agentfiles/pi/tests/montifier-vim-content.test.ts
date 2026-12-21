// Frame-free row text, message text edits and their undo history. No Pi runtime required.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blankFrame, contentText, EditHistory, HistoryLimit, replaceText,
} from "../extensions/montifier/vim/content.ts";

test("frames turn into spaces; columns and titles stay", () => {
  assert.equal(blankFrame("╭─ $ ls ──────╮"), "   $ ls" + " ".repeat(8));
  assert.equal(blankFrame("│ hello │ x  │"), "  hello │ x   ");
  assert.equal(blankFrame("  ▏hello ▏  "), "   hello ▏  ");
  assert.equal(blankFrame("─".repeat(14)), " ".repeat(14));
  assert.equal(blankFrame("  plain │ text"), "  plain │ text");
  assert.equal(blankFrame("   "), "   ");
});

test("only text is edited; images, thinking and tool calls keep their places", () => {
  const thinking = { type: "thinking", thinking: "hmm" };
  const tool = { type: "toolCall", id: "call", name: "read", arguments: {} };
  const image = { type: "image", data: "", mimeType: "image/png" };
  assert.equal(contentText("plain"), "plain");
  assert.equal(replaceText("plain", "edited"), "edited");
  const answer = [thinking, { type: "text", text: "one" }, tool, { type: "text", text: "two" }];
  assert.equal(contentText(answer), "one\n\ntwo");
  assert.deepEqual(replaceText(answer, "new"), [thinking, { type: "text", text: "new" }, tool]);
  assert.deepEqual(replaceText([image, { type: "text", text: "see" }], "look"),
    [image, { type: "text", text: "look" }]);
  assert.deepEqual(replaceText([tool], "added"), [tool, { type: "text", text: "added" }]);
});

test("undo history: a new edit clears redo, the limit drops the oldest", () => {
  const history = new EditHistory();
  const edit = (targetId: string) => ({ targetId, before: "a", after: "b" });
  history.record(edit("one"));
  history.record(edit("two"));
  assert.equal(history.takeUndo()?.targetId, "two");
  assert.equal(history.redo.length, 1);
  assert.equal(history.takeRedo()?.targetId, "two");
  history.takeUndo();
  history.record(edit("three"));
  assert.equal(history.redo.length, 0);
  history.takeUndo();
  history.restoreUndo();
  assert.deepEqual(history.undo.map((item) => item.targetId), ["one", "three"]);
  for (let index = 0; index < HistoryLimit + 5; index++) history.record(edit(`n${index}`));
  assert.equal(history.undo.length, HistoryLimit);
  const saved = JSON.parse(JSON.stringify(history));
  assert.equal(saved.version, 1);
  assert.equal(new EditHistory(saved).undo.length, HistoryLimit);
});
