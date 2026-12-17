// No Pi runtime required.
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expandHome } from "../shared/paths.ts";

test("expand a leading ~ only", () => {
  assert.equal(expandHome("~"), homedir());
  assert.equal(expandHome("~/notes/a.md"), join(homedir(), "notes", "a.md"));
  assert.equal(expandHome("~user/a.md"), "~user/a.md");
  assert.equal(expandHome("/tmp/~/a.md"), "/tmp/~/a.md");
  assert.equal(expandHome("relative/a.md"), "relative/a.md");
});
