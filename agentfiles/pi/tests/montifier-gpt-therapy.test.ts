import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import gptTherapy from "../extensions/montifier-gpt-therapy/index.ts";
import {
  details, observeRequest, observeStream, referenceHash,
} from "../extensions/montifier-gpt-therapy/diagnostics.ts";

const hooks = new Map();
const commands = new Map();
const events = new EventEmitter();
const reports: string[] = [];
gptTherapy({
  events: { emit: events.emit.bind(events) },
  sendMessage(message, options) {
    assert.equal(message.display, true);
    assert.equal(options?.triggerTurn, false);
    assert.ok(typeof message.content === "string");
    reports.push(message.content);
  },
  registerCommand(name: string, command: unknown) {
    commands.set(name, command);
  },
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

test("read the last effort and prompt patches, not examples inside memory or user messages", () => {
  const original = "<rules>\n- Be concise in your responses\n</rules>";
  const revised = prompt({ messages: [{ role: "system", sections: { rules: original } }] },
    { model: { provider: "openai" } }).messages[0].sections.rules;
  const input = [
    { role: "developer", content: original },
    { role: "developer", content: `Updated system prompt section "rules":\n\n${revised}` },
    { role: "developer", content: `<user_memory>\n${original}\n</user_memory>` },
    { role: "user", content: original },
    { type: "configuration_update", reasoning: { effort: "low" } },
    { type: "configuration_update", reasoning: { effort: "xhigh" } },
  ];
  const observed = observeRequest(1, "openai", { input, reasoning: { effort: "medium" } });
  assert.equal(observed.rules, "revised");
  assert.equal(observed.effort, "xhigh");
  input.push({ role: "developer", content: 'Removed system prompt section "rules".' });
  assert.equal(observeRequest(1, "openai", { input }).rules, "not observed");
});

test("AstraComical comparison uses the full body and retains no prompt text", () => {
  const file = new URL("../skills/astra-comical/SKILL.md", import.meta.url);
  const skill = readFileSync(file, "utf8").trim();
  const reference = referenceHash();
  assert.ok(reference);
  for (const body of [skill, skill.slice(0, -1)]) {
    const content = `<astra-comical_skill>\n${body}\n</astra-comical_skill>`;
    const observed = observeRequest(1, "openai", { input: [{ role: "developer", content }] });
    assert.equal(observed.astraHash === reference, body === skill);
    assert.ok(!JSON.stringify(observed).includes("name: astra-comical"));
  }
});

test("requested model never fills a missing report; zero tokens differs from unknown", () => {
  const observed = observeRequest(1, "openai-codex", { model: "requested" });
  observeStream(observed, { type: "response.created", response: { model: "reported" } });
  assert.equal(observed.reasoningTokens, undefined);
  observeStream(observed, { type: "response.completed", response: {
    usage: { output_tokens_details: { reasoning_tokens: 0 } },
  } });
  assert.match(details(observed, undefined), /start reported, end unknown/);
  assert.equal(observed.reasoningTokens, 0);
  assert.match(details(observed, undefined), /HTTP: not observed/);
});

test("panel, latest prompt and history share observations, not raw payloads or headers", async () => {
  const ctx = { model: { provider: "openai-codex", api: "openai-codex-responses" } };
  const updates: unknown[] = [];
  events.on("montifier:therapy", (data) => updates.push(data));
  hooks.get("before_agent_start")();
  request({ payload: { model: "previous" } }, ctx);
  hooks.get("before_agent_start")();
  request({ payload: { model: "first", input: [{ role: "user", content: "private-message" }] } }, ctx);
  const response = hooks.get("after_provider_response");
  response({ status: 429, headers: {} });
  response({ status: 200, headers: {
    "x-codex-safety-buffering-enabled": "true", "x-codex-turn-state": "private-header",
  } });
  hooks.get("provider_stream_event")({ provider: "openai-codex", data: {
    type: "response.completed", response: { model: "different" },
  } });
  hooks.get("message_end")({ message: { role: "assistant", stopReason: "toolUse" } });
  assert.equal(reports.length, 1);
  const warning = reports.shift()!;
  assert.match(warning, /model ID mismatch/);
  assert.match(warning, /response.completed/);
  assert.match(warning, /Requested: first/);
  assert.match(warning, /Reported:\s+different/);
  request({ payload: { model: "second" } }, ctx);
  await commands.get("therapy-status").handler("", ctx);
  await commands.get("therapy-history").handler("", ctx);
  assert.equal(reports.length, 2);
  assert.match(reports[0], /^\/therapy-status\n/);
  assert.match(reports[1], /^\/therapy-history\n/);
  assert.match(reports[0], /429 -> 200; buffering: true/);
  assert.match(reports[0], /end different/);
  assert.match(reports[0], /Requested: second/);
  assert.doesNotMatch(reports[0], /previous/);
  assert.match(reports[1], /previous/);
  assert.match(JSON.stringify(updates), /"finishedAs":"different"/);
  assert.doesNotMatch(JSON.stringify([warning, reports, updates]), /private-header|private-message/);
  hooks.get("session_shutdown")();
  assert.equal(updates.at(-1), undefined);
  await commands.get("therapy-history").handler("", ctx);
  await commands.get("therapy-status").handler("", ctx);
  assert.equal(reports.length, 4);
  assert.match(reports[2], /^\/therapy-history\n[\s\S]*No OpenAI requests observed/);
  assert.match(reports[3], /^\/therapy-status\n[\s\S]*No OpenAI requests observed/);
});

test("warn once per request and keep an opening mismatch in the panel through completion", () => {
  const ctx = { model: { provider: "openai", api: "openai-responses" } };
  const stream = hooks.get("provider_stream_event");
  const before = reports.length;
  for (const closing of ["requested", "different"]) {
    request({ payload: { model: "requested" } }, ctx);
    stream({ provider: "openai", data: { type: "response.created", response: { model: "different" } } });
    let panelModel: string | undefined;
    events.once("montifier:therapy", (update) => { panelModel = update.mismatchedModel; });
    stream({ provider: "openai", data: { type: "response.completed", response: { model: closing } } });
    assert.equal(panelModel, "different");
    hooks.get("message_end")({ message: { role: "assistant", stopReason: "stop" } });
  }
  assert.equal(reports.length, before + 2);
  for (const warning of reports.slice(before)) assert.match(warning, /response.created/);
});

test("matching or missing model IDs don't trigger a warning", () => {
  const ctx = { model: { provider: "openai-codex", api: "openai-codex-responses" } };
  const before = reports.length;
  for (const model of ["same", undefined]) {
    request({ payload: { model } }, ctx);
    const stream = hooks.get("provider_stream_event");
    stream({ provider: "openai-codex", data: { type: "response.created", response: { model: "same" } } });
    stream({ provider: "openai-codex", data: { type: "response.completed", response: {} } });
    hooks.get("message_end")({ message: { role: "assistant", stopReason: "stop" } });
  }
  assert.equal(reports.length, before);
});
