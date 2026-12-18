// Synthetic credentials, in-memory cache and mock HTTP only.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { RefreshModelsContext } from "@earendil-works/pi-ai";
import { discovery } from "../extensions/montifier-model-discovery/discovery.ts";

const Config = { discoverModels: true, api: "openai-completions", baseUrl: "https://example.org/v1/" };

function context(): RefreshModelsContext {
  const ctx: RefreshModelsContext = {
    baseUrl: Config.baseUrl,
    allowNetwork: true,
    signal: new AbortController().signal,
    credential: { type: "api_key", key: "test-key" },
    async publish({ persist }) {
      ctx.stored = persist ?? undefined;
      return true;
    },
  };
  return ctx;
}

test("discovers distinct IDs, honors limits and never trusts remote routing fields", async () => {
  const refresh = discovery("example", () => Config, async (url, init) => {
    assert.equal(String(url), "https://example.org/v1/models");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-key");
    assert.equal(init?.redirect, "error");
    return Response.json({ data: [
      { id: "one", context_length: 65536, max_output_tokens: 4096, baseUrl: "https://other.invalid" },
      { id: "two", context_length: -1 }, "two", {}, null,
    ] });
  }).refreshModels!;

  const ctx = context();
  const models = await refresh(ctx);
  assert.deepEqual(models.map(model => model.id), ["one", "two"]);
  assert.equal(models[0].baseUrl, Config.baseUrl);
  assert.ok("maxTokens" in models[0] && "maxTokens" in models[1]);
  assert.equal(models[0].contextWindow, 65536);
  assert.equal(models[0].maxTokens, 4096);
  assert.equal(models[1].contextWindow, 128000);
  assert.equal(models[1].maxTokens, 16384);
  assert.ok(!JSON.stringify(ctx.stored).includes("test-key"));
});

test("provider reasoning defaults fill gaps without overriding explicit capabilities", async () => {
  const config = {
    ...Config,
    defaultReasoning: true,
    models: [{ id: "disabled", reasoning: false }, { id: "local" }],
  };
  const request = async () => Response.json({ data: [
    "bare", { id: "unspecified" }, { id: "plain", reasoning: false },
    { id: "enabled", reasoning: true }, { id: "disabled", reasoning: true },
  ] });

  const ctx = context();
  const refresh = discovery("example", () => config, request).refreshModels!;
  const models = await refresh(ctx);
  assert.deepEqual(models.map(model => "reasoning" in model && model.reasoning),
    [true, true, false, true, false, true]);
  assert.deepEqual(await refresh({ ...ctx, allowNetwork: false }), models);

  const defaults = await discovery("example", () => Config, request).refreshModels!(context());
  assert.deepEqual(defaults.map(model => "reasoning" in model && model.reasoning),
    [false, false, false, true, true]);
});

test("offline restores the last good catalog; failed refreshes don't replace it", async () => {
  const ctx = context();
  const config = { ...Config, models: [{ id: "local" }] };
  let response = Response.json({ data: [{ id: "remote" }] });
  const refresh = discovery("example", () => config, async () => response).refreshModels!;
  const first = await refresh(ctx);
  assert.deepEqual(first.map(model => model.id), ["remote", "local"]);
  assert.deepEqual(ctx.stored?.models.map(model => model.id), ["remote"]);

  response = Response.json({ data: [] });
  await assert.rejects(refresh(ctx), /no usable IDs/);
  response = new Response(null, { status: 503 });
  await assert.rejects(refresh(ctx), /HTTP 503/);
  assert.deepEqual(await refresh({ ...ctx, allowNetwork: false }), first);
});

test("no requests without opt-in, a matching URL and an API key", async () => {
  const ctx = context();
  const config = { ...Config };
  const refresh = discovery("example", () => config, async () => assert.fail("unexpected fetch"))
    .refreshModels!;

  assert.deepEqual(await refresh({ ...ctx, allowNetwork: false }), []);
  await assert.rejects(refresh({ ...ctx, credential: undefined }), /API key/);
  await assert.rejects(refresh({ ...ctx, baseUrl: "https://other.invalid" }), /baseUrl/);
  config.discoverModels = false;
  await assert.rejects(refresh(ctx), /discoverModels/);
});
