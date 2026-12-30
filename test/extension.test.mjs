import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import hips from "../extensions/hips.js";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const registered = [];
hips({ registerProvider: (id, config) => registered.push({ id, ...config }) });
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
