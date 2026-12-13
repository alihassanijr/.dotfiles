// Offline state-machine checks; no Pi instance, filesystem mutations, or tool execution.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FocusQueue } from "../extensions/permission-focus/queue.ts";

test("one release hands every ask to the engine; only decisions decrement the count", async () => {
  const reports: string[] = [];
  const queue = new FocusQueue((count, held) => reports.push(`${count}:${held}`));
  const first = queue.enter({ requestId: "first" }, true);
  const second = queue.enter({ requestId: "second" }, false);
  let passed = false;
  void first.then(() => { passed = true; });
  await Promise.resolve();
  assert.equal(passed, false);
  assert.equal(queue.waitingForReview, true);
  queue.review();
  assert.equal((await first).kind, "defer");
  assert.equal((await second).kind, "defer");
  queue.finish("unrelated");
  queue.finish("first");
  const arrivingDuringReview = queue.enter({ requestId: "third" }, true);
  assert.equal((await arrivingDuringReview).kind, "defer");
  queue.finish("second");
  queue.finish("third");
  assert.deepEqual(reports, ["1:true", "2:true", "2:false", "1:false", "2:false", "1:false", "0:false"]);
});

test("A is answered before B's permission check arrives; both use the same review", async () => {
  const reports: Array<[number, boolean, number]> = [];
  const queue = new FocusQueue((...status) => reports.push(status));
  queue.beginBatch(["A", "B"]);
  const first = queue.enter({ requestId: "ask-A", toolCallId: "A" }, true);
  queue.review();
  assert.equal((await first).kind, "defer");
  queue.finish("ask-A");
  assert.deepEqual(reports.at(-1), [0, false, 2]); // No open dialog, but not ready to type.
  queue.finishTool("A");
  assert.deepEqual(reports.at(-1), [0, false, 1]);

  const second = queue.enter({ requestId: "ask-B", toolCallId: "B" }, true);
  assert.equal(queue.waitingForReview, false); // No second release, even with the draft intact.
  assert.equal((await second).kind, "defer"); // The engine must still decide B.
  queue.finish("ask-B");
  assert.deepEqual(reports.at(-1), [0, false, 1]);
  queue.finishTool("B");
  assert.deepEqual(reports.filter(([asks, , calls]) => !asks && !calls), [[0, false, 0]]);

  queue.beginBatch(["C"]);
  const next = queue.enter({ requestId: "ask-C", toolCallId: "C" }, true);
  assert.equal(queue.waitingForReview, true);
  queue.close();
  assert.equal((await next).kind, "deny");
});

test("a release covers children of an announced tool, not unrelated calls in the gap", async () => {
  const queue = new FocusQueue(() => {});
  queue.beginBatch(["parent"]);
  queue.startNestedCall("parent", "child-A");
  const first = queue.enter({ requestId: "first", toolCallId: "child-A" }, true);
  queue.review();
  assert.equal((await first).kind, "defer");
  queue.finishTool("child-A");

  queue.startNestedCall("parent", "child-B");
  const second = queue.enter({ requestId: "second", toolCallId: "child-B" }, true);
  assert.equal(queue.waitingForReview, false);
  assert.equal((await second).kind, "defer");
  queue.finishTool("child-B");
  const unrelated = queue.enter({ requestId: "other", toolCallId: "unrelated" }, true);
  assert.equal(queue.waitingForReview, true);
  queue.close();
  assert.equal((await unrelated).kind, "deny");
});

test("idle asks go straight to the engine; a new batch protects an unfinished draft again", async () => {
  const queue = new FocusQueue(() => {});
  assert.equal((await queue.enter({ requestId: "idle" }, false)).kind, "defer");
  queue.finish("idle");
  const held = queue.enter({ requestId: "typing" }, true);
  assert.equal(queue.waitingForReview, true);
  queue.close();
  assert.equal((await held).kind, "deny");
  assert.equal((await queue.enter({ requestId: "stale" }, false)).kind, "deny");
});

test("abort and tool termination deny held asks without releasing a sibling", async () => {
  const queue = new FocusQueue(() => {});
  const controller = new AbortController();
  const first = queue.enter({ requestId: "abort" }, true, controller.signal);
  const second = queue.enter({ requestId: "end", toolCallId: "call" }, true);
  controller.abort();
  assert.equal((await first).kind, "deny");
  assert.equal(queue.waitingForReview, true);
  queue.finishTool("call");
  assert.equal((await second).kind, "deny");
  assert.equal(queue.waitingForReview, false);
});
