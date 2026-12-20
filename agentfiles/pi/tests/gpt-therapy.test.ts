import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import gptTherapy from "../extensions/montifier-gpt-therapy/index.ts";

const hooks = new Map();
gptTherapy({
  on(name: string, handler: unknown) {
    hooks.set(name, handler);
    return () => hooks.delete(name);
  },
} as ExtensionAPI);

const prompt = hooks.get("context_with_system");
const request = hooks.get("before_provider_request");
const config = new URL("../extensions/montifier-gpt-therapy/config.json", import.meta.url);
const { openaiVerbosity } = JSON.parse(readFileSync(config, "utf8"));

for (const provider of ["openai", "openai-codex"]) {
  const ctx = { model: { provider, api: `${provider}-responses` } };

  test(`${provider}: edit the two hints, not the skill list, memory or saved transcript`, () => {
    const rules = "<rules>\n- Be concise in your responses\n- Keep this rule\n</rules>";
    const hint = "Use the read tool to load a skill's file when the task matches its description.";
    const list = "<available_skills>example</available_skills>";
    const skills = `<skills>\n${hint}\n${list}\n</skills>`;
    const messages = [
      { role: "system", sections: { rules, user_memory: hint } },
      { role: "user", content: hint },
      { role: "system", sections: { skills, cwd: null } },
    ];
    const saved = structuredClone(messages);
    const [head, user, patch] = prompt({ messages }, ctx).messages;
    assert.match(head.sections.rules, /concise as appropriate/);
    assert.match(head.sections.rules, /Keep this rule/);
    assert.equal(head.sections.user_memory, hint);
    assert.equal(user.content, hint);
    assert.ok(!patch.sections.skills.includes(hint));
    assert.match(patch.sections.skills, /ask and wait before reading/);
    assert.ok(patch.sections.skills.includes(list));
    assert.equal(patch.sections.cwd, null);
    assert.deepEqual(messages, saved);
  });

  test(`${provider}: preserve response format and reasoning effort`, () => {
    const text = { format: { type: "text" }, verbosity: "low" };
    const payload = { text, reasoning: { effort: "high" } };
    assert.deepEqual(request({ payload }, ctx), {
      ...payload, text: { format: text.format, verbosity: openaiVerbosity },
    });
    assert.equal(payload.text.verbosity, "low");
    assert.deepEqual(request({ payload: {} }, ctx), { text: { verbosity: openaiVerbosity } });
  });
}

test("other providers keep their own prompt and payload, even on the Responses API", () => {
  const ctx = { model: { provider: "other", api: "openai-responses" } };
  assert.equal(prompt({ messages: [] }, ctx), undefined);
  assert.equal(request({ payload: {} }, ctx), undefined);
});
