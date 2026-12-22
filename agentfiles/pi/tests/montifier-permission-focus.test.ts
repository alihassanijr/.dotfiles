// Offline state-machine checks; no Pi instance, filesystem mutations, or tool execution.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FocusQueue } from "../extensions/montifier-permission-focus/queue.ts";

test("five seconds since typing releases the batch, not five seconds per ask", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const queue = new FocusQueue(() => {});
  queue.beginBatch(["A", "B", "C"]);
  queue.noteInput();
  ctx.mock.timers.tick(4_000);
  const first = queue.enter({ requestId: "first", toolCallId: "A" }, true);
  ctx.mock.timers.tick(999);
  const second = queue.enter({ requestId: "second", toolCallId: "B" }, true);
  assert.equal(queue.waitingForReview, true);
  assert.equal(queue.reviewingCall("first"), undefined);
  ctx.mock.timers.tick(1);
  assert.equal(queue.waitingForReview, false);
  assert.equal((await first).kind, "defer");
  assert.equal((await second).kind, "defer");
  assert.equal(queue.reviewingCall("first"), "A");
  assert.equal(queue.reviewingCall("second"), "B");
  queue.finishTool("A");
  assert.equal(queue.reviewingCall("first"), undefined);
  queue.finishTool("B");
  queue.noteInput();
  assert.equal((await queue.enter({ requestId: "third", toolCallId: "C" }, true)).kind, "defer");
  queue.close();
});

test("typing resets the deadline; an idle draft does not park the next ask", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const queue = new FocusQueue(() => {});
  queue.noteInput();
  const held = queue.enter({ requestId: "typing" }, false);
  ctx.mock.timers.tick(4_999);
  queue.noteInput();
  ctx.mock.timers.tick(4_999);
  assert.equal(queue.waitingForReview, true);
  ctx.mock.timers.tick(1);
  assert.equal(queue.waitingForReview, false);
  assert.equal((await held).kind, "defer");
  queue.finish("typing");
  assert.equal((await queue.enter({ requestId: "idle-draft" }, true)).kind, "defer");
  queue.finish("idle-draft");
  queue.noteInput();
  ctx.mock.timers.tick(750);
  assert.equal((await queue.enter({ requestId: "empty" }, false)).kind, "defer");
});

test("manual review, cancellation and shutdown retire the old timer", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const reports: number[] = [];
  const queue = new FocusQueue((count) => reports.push(count));
  const manual = queue.enter({ requestId: "manual" }, true);
  queue.review();
  assert.equal((await manual).kind, "defer");
  queue.finish("manual");
  ctx.mock.timers.tick(1_000);
  queue.noteInput();
  const aborted = queue.enter({ requestId: "abort" }, true);
  queue.finish("abort");
  assert.equal((await aborted).kind, "deny");
  ctx.mock.timers.tick(1_000);
  queue.noteInput();
  const next = queue.enter({ requestId: "next" }, true);
  ctx.mock.timers.tick(4_000);
  assert.equal(queue.waitingForReview, true);
  queue.close();
  assert.equal((await next).kind, "deny");
  const count = reports.length;
  ctx.mock.timers.tick(5_000);
  assert.equal(reports.length, count);
});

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

test("a pause holds even a released batch's asks; unpause restarts the idle clock", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const queue = new FocusQueue(() => {});
  queue.beginBatch(["A", "B"]);
  queue.noteInput();
  const first = queue.enter({ requestId: "first", toolCallId: "A" }, false);
  queue.review();
  assert.equal((await first).kind, "defer");
  queue.pause();
  const second = queue.enter({ requestId: "second", toolCallId: "B" }, false);
  ctx.mock.timers.tick(60_000);
  queue.review();
  assert.equal(queue.waitingForReview, true);
  queue.unpause();
  ctx.mock.timers.tick(4_999);
  assert.equal(queue.waitingForReview, true);
  ctx.mock.timers.tick(1);
  assert.equal(queue.waitingForReview, false);
  assert.equal((await second).kind, "defer");
  queue.close();
});
