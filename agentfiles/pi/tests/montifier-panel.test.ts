import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog, cycle, refreshTime, toggle } from "../extensions/montifier-panel/panel.ts";
import { SkillUsage } from "../shared/skill-usage.ts";

test("hidden is one step from brief; off cannot be reopened with the cycle key", () => {
  assert.equal(cycle("brief"), "detailed");
  assert.equal(cycle("detailed"), "hidden");
  assert.equal(cycle("hidden"), "brief");
  for (const mode of ["brief", "detailed", "hidden"] as const) {
    const disabled = toggle(mode);
    assert.equal(disabled, "off");
    assert.equal(cycle(disabled), "off");
    assert.equal(toggle(disabled), "brief");
  }
});

test("memory refresh shows the local date and time, including just after midnight", () => {
  const stamp = new Date(2026, 0, 2, 0, 4, 5).getTime();
  assert.equal(refreshTime(stamp), "2026-01-02 00:04:05");
  assert.equal(refreshTime(undefined), "unavailable");
});

test("the MCP catalog counts exposed server tools, not withdrawn or unrelated tools", () => {
  const sourceInfo = { source: "builtin", path: "builtin:mcp" };
  const namespace = { name: "mcp__docs" };
  assert.deepEqual(catalog([
    { sourceInfo, namespace, exposure: "direct" },
    { sourceInfo, namespace, exposure: "deferred" },
    { sourceInfo, namespace, exposure: "hidden" },
    { sourceInfo, exposure: "direct" },
    { sourceInfo: { source: "local" }, namespace, exposure: "direct" },
  ]), ["docs (2)"]);
});

test("a skill read counts only once its own successful result arrives", () => {
  const usage = new SkillUsage();
  usage.observe({ role: "assistant", content: [
    { type: "toolCall", id: "one", name: "read", arguments: { path: "skills/alpha/SKILL.md" } },
    { type: "toolCall", id: "two", name: "read", arguments: { path: "skills/beta/SKILL.md" } },
  ] });
  assert.equal(usage.names.size, 0);
  usage.observe({ role: "toolResult", toolName: "read", toolCallId: "two", isError: true });
  usage.observe({ role: "toolResult", toolName: "read", toolCallId: "other", isError: false });
  assert.equal(usage.names.size, 0);
  usage.observe({ role: "toolResult", toolName: "read", toolCallId: "one", isError: false });
  usage.observe({ role: "user", content: '<skill name="gamma" location="skills/gamma/SKILL.md">' });
  assert.deepEqual([...usage.names], ["alpha", "gamma"]);
});
