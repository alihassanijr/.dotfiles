// No Pi runtime or terminal required.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ReviewWindow } from "../shared/review-panel/navigation.ts";

test("inline file panels recompute half height, page and clamp after reflow", () => {
  const view = new ReviewWindow();
  view.resize(90, 41, 100, 3);
  assert.equal(view.visible, 17);
  view.page(1);
  assert.equal(view.top, 17);
  view.resize(90, 20, 100, 3); // Height-only resize.
  assert.equal(view.visible, 7);
  assert.equal(view.top, 17);
  view.page(-1);
  assert.equal(view.top, 10);
  view.move(1);
  assert.equal(view.top, 11);
  view.move(-20);
  assert.equal(view.top, 0);
  for (let step = 0; step < 20; step++) view.page(1);
  assert.equal(view.top + view.visible, 100);
  view.resize(45, 21, 200, 3); // A narrower pane wraps the same diff to more rows.
  assert.equal(view.top + view.visible, 200);
  view.resize(120, 60, 8, 3);
  assert.equal(view.top, 0);
  assert.equal(view.visible, 8);
  assert.equal(view.scrollable, false);
  view.resize(20, 60, 8, 3); // Too narrow to show anything.
  view.page(1);
  assert.equal(view.top, 0);
});
