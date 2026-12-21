import assert from "node:assert/strict";
import { test } from "node:test";
import { contextMeter } from "../extensions/montifier-footer/meter.ts";

test("the moving fill never erases the percentage or window size or changes the width", () => {
  for (const limit of ["32k", "200k", "1.0M"]) {
    for (let step = 0; step <= 1000; step++) {
      const usage = step / 10;
      const { filled, fraction, track } = contextMeter(usage, limit);
      const text = filled + fraction + track;
      assert.equal(text.length, 16);
      assert.ok(text.includes(`${Math.round(usage)}% · ${limit}`), `missing label at ${usage}`);
    }
  }
});

test("near 40% the digits stay in text runs, not the fill-colored partial block", () => {
  const meter = contextMeter(40, "200k");
  assert.equal(meter.filled.trim(), "40%");
  assert.equal(meter.fraction, "");
  assert.equal(meter.track.trim(), "· 200k");
  assert.equal(contextMeter(3, "200k").fraction, "▌");
});

test("the fill crosses the percentage and saturates without hiding excess usage", () => {
  assert.equal(contextMeter(0, "200k").filled, "");
  assert.equal(contextMeter(50, "200k").filled.length, 8);
  assert.equal(contextMeter(100, "200k").track, "");
  assert.equal(contextMeter(101, "200k").filled.trim(), "101% · 200k");
  assert.equal(contextMeter(69, "200k").tone, "accent");
  assert.equal(contextMeter(70, "200k").tone, "warning");
  assert.equal(contextMeter(89, "200k").tone, "warning");
  assert.equal(contextMeter(90, "200k").tone, "error");
});
