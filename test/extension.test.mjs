import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import hips from "../extensions/hips.js";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
/** What the extension registers when Pi loads it. */
async function register() {
  const registered = [];
  await hips({ registerProvider: (id, config) => registered.push({ id, ...config }) });
  return registered;
}

// The tests below read the shipped list: no test reaches the network.
process.env.PI_OFFLINE = "1";
const shipped = JSON.parse(await readFile(new URL("../models.json", import.meta.url), "utf8"));
const registered = await register();
const [provider] = registered;
const chat = provider.models.filter((model) => model.type === "chat");
const pictures = provider.models.filter((model) => model.type === "image");

test("registers HIPS", () => {
  assert.equal(registered.length, 1);
  assert.equal(provider.id, "hips");
  assert.equal(provider.baseUrl, "https://ai.hips.com/v1");
  assert.equal(provider.apiKey, "$HIPS_API_KEY");
  assert.equal(provider.api, "openai-completions");
  assert.equal(provider.headers, undefined);
  assert.deepEqual(pkg.pi.extensions, ["./extensions/hips.js"]);
  assert.ok(pkg.keywords.includes("pi-package"));
});

test("lists models with limits and prices", () => {
  assert.ok(chat.length > 0);
  for (const model of chat) {
    assert.ok(model.contextWindow > 0 && model.maxTokens > 0 && model.maxTokens <= 32_000, model.id);
    assert.ok(model.cost.input > 0 && model.cost.output > 0 && model.cost.cacheRead > 0, model.id);
    if (!model.api) assert.equal(model.compat.supportsStore, false, model.id);
  }
  assert.equal(new Set(provider.models.map((model) => model.id)).size, provider.models.length);
});

test("pins the Certified pool, fallback off, only where a model has one", () => {
  const pinned = { "x-hips-pool": "certified", "x-hips-fallback": "false" };
  const withPool = chat.filter((model) => model.headers);
  assert.ok(withPool.length > 0 && withPool.length < chat.length);
  assert.ok(pictures.some((model) => model.headers) && pictures.some((model) => !model.headers));
  for (const model of withPool) assert.deepEqual(model.headers, pinned, model.id);
});

test("runs Claude models on the Messages route", () => {
  const claude = provider.models.filter((model) => model.id.startsWith("claude-"));
  assert.ok(claude.length > 0);
  for (const model of claude) {
    assert.equal(model.api, "anthropic-messages", model.id);
    assert.equal(model.baseUrl, "https://ai.hips.com", model.id);
    assert.equal(model.headers, undefined, model.id);
    assert.equal(model.compat.supportsEagerToolInputStreaming, false, model.id);
  }
});

test("says what each thinking level sends", () => {
  for (const model of chat.filter((entry) => entry.reasoning)) {
    assert.deepEqual(Object.keys(model.thinkingLevelMap), ["off", "minimal", "low", "medium", "high", "xhigh", "max"], model.id);
    assert.ok(Object.values(model.thinkingLevelMap).some((effort) => effort !== null && effort !== "none"), model.id);
  }
});

/** Calls the image implementation with a stand-in fetch and returns what it sent. */
async function draw(input, extra = {}) {
  const sent = [];
  const model = pictures.find((entry) => entry.input.includes("image"));
  const result = await provider.images[model.api].generateImages(
    { ...model, provider: "hips" },
    { input },
    {
      apiKey: "not-a-key",
      fetch: async (url, request) => {
        sent.push({ url, ...request });
        return new Response(JSON.stringify({ data: [{ b64_json: "iVBORw0KGgo=" }] }));
      },
      ...extra,
    },
  );
  return { model, result, sent: sent[0] };
}

test("makes an image from a prompt", async () => {
  assert.ok(pictures.length > 0);
  const { model, result, sent } = await draw([{ type: "text", text: "a lighthouse" }], { aspectRatio: "16:9" });
  assert.equal(sent.url, "https://ai.hips.com/v1/images/generations");
  assert.equal(sent.headers.authorization, "Bearer not-a-key");
  assert.deepEqual(JSON.parse(sent.body), { model: model.id, prompt: "a lighthouse", aspect_ratio: "16:9" });
  assert.deepEqual(result.output, [{ type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }]);
  assert.equal(result.stopReason, "stop");
});

test("edits when the input has an image", async () => {
  const { model, sent } = await draw([{ type: "text", text: "at night" }, { type: "image", data: "aGk=", mimeType: "image/png" }]);
  assert.equal(sent.url, "https://ai.hips.com/v1/images/edits");
  assert.equal(sent.body.get("model"), model.id);
  assert.equal(sent.body.get("prompt"), "at night");
  assert.equal(sent.body.get("image").type, "image/png");
  assert.equal(sent.headers["content-type"], undefined);
});

test("says why an image call failed", async () => {
  const { result } = await draw([{ type: "text", text: "x" }], { fetch: async () => new Response("no credit", { status: 402 }) });
  assert.equal(result.stopReason, "error");
  assert.equal(result.errorMessage, "HIPS images returned 402: no credit");
});

/** A public list with one model of each case. */
function catalog() {
  const model = (id, status, over = {}) => ({
    id,
    name: `Maker: ${id}`,
    status,
    task: "chat",
    modalities: { input: ["text", "image"], output: ["text"] },
    limits: { context_tokens: 100_000, max_output_tokens: 50_000 },
    pools: [{ pool: "certified", supported_parameters: ["tools"] }],
    ...over,
  });
  const price = (id, kind, amount_micros) => ({ model: id, pool: "certified", kind, amount_micros, unit: "per_million_tokens", pricing_mode: "market" });
  const models = [
    model("new-live", "live"),
    model("new-preview", "preview"),
    model("old", "retired"),
    model("no-tools", "live", { pools: [{ pool: "certified", supported_parameters: [] }] }),
    model("new-picture", "preview", { task: "image_generation", options: {} }),
  ];
  return { data: { models, prices: models.flatMap(({ id }) => [price(id, "language_input", 250_000), price(id, "language_output", 1_500_000)]) } };
}

/** Loads the extension against a stand-in `fetch`, not offline. */
async function loadWith(stub) {
  const real = globalThis.fetch;
  const asked = [];
  delete process.env.PI_OFFLINE;
  globalThis.fetch = async (url, request) => {
    asked.push({ url, ...request });
    return stub();
  };
  try {
    return { models: (await register())[0].models, asked };
  } finally {
    globalThis.fetch = real;
    process.env.PI_OFFLINE = "1";
  }
}

test("reads today's public list at start, without a key", async () => {
  const { models, asked } = await loadWith(async () => new Response(JSON.stringify(catalog())));
  assert.deepEqual(models.map((model) => model.id), ["new-live", "new-preview", "new-picture"]);
  const [chatModel] = models;
  assert.equal(chatModel.name, "new-live");
  assert.equal(chatModel.contextWindow, 100_000);
  assert.equal(chatModel.maxTokens, 32_000);
  assert.deepEqual(chatModel.cost, { input: 0.25, output: 1.5, cacheRead: 0.25, cacheWrite: 0.25 });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, "https://hips.com/api/models");
  assert.equal(asked[0].headers, undefined);
  assert.ok(asked[0].signal instanceof AbortSignal);
});

test("serves the shipped list where today's cannot be read", async () => {
  const failures = {
    unreachable: () => Promise.reject(new TypeError("fetch failed")),
    "server error": async () => new Response("no", { status: 503 }),
    "not a list": async () => new Response("<html>"),
    "no model to offer": async () => new Response(JSON.stringify({ data: { models: [], prices: [] } })),
  };
  for (const [name, stub] of Object.entries(failures)) {
    const { models } = await loadWith(stub);
    assert.deepEqual(models, shipped, name);
  }
});

test("asks nothing when Pi is offline", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => assert.fail("fetched while offline");
  try {
    assert.deepEqual((await register())[0].models, shipped);
  } finally {
    globalThis.fetch = real;
  }
});
