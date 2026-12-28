import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import hips from "../extensions/hips.js";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const registered = [];
hips({ registerProvider: (id, config) => registered.push({ id, ...config }) });
const [provider] = registered;

test("registers HIPS, in the Certified pool without fallback", () => {
  assert.equal(registered.length, 1);
  assert.equal(provider.id, "hips");
  assert.equal(provider.baseUrl, "https://ai.hips.com/v1");
  assert.equal(provider.apiKey, "$HIPS_API_KEY");
  assert.equal(provider.api, "openai-completions");
  assert.deepEqual(provider.headers, { "x-hips-pool": "certified", "x-hips-fallback": "false" });
  assert.deepEqual(pkg.pi.extensions, ["./extensions/hips.js"]);
  assert.ok(pkg.keywords.includes("pi-package"));
});

test("lists open-weight models with limits, prices and no store field", () => {
  assert.ok(provider.models.length > 0);
  for (const model of provider.models) {
    assert.doesNotMatch(model.id, /uncensor|abliterat|router/, model.id);
    assert.ok(model.contextWindow > 0 && model.maxTokens > 0 && model.maxTokens <= 32_000, model.id);
    assert.ok(model.cost.input > 0 && model.cost.output > 0 && model.cost.cacheRead > 0, model.id);
    assert.equal(model.compat.supportsStore, false, model.id);
  }
});

test("says what each thinking level sends", () => {
  for (const model of provider.models.filter((entry) => entry.reasoning)) {
    assert.deepEqual(Object.keys(model.thinkingLevelMap), ["off", "minimal", "low", "medium", "high", "xhigh", "max"], model.id);
    assert.ok(Object.values(model.thinkingLevelMap).some((effort) => effort !== null && effort !== "none"), model.id);
  }
});
