// Writes models.json from HIPS's public model and price list.
import { writeFile } from "node:fs/promises";

const LIST_URL = "https://hips.com/api/models";
const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
// The most output asked for in one request: HIPS counts the requested output against the tokens per minute.
const OUTPUT_CEILING = 32_000;

const response = await fetch(process.argv[2] ?? LIST_URL);
if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
const { data } = await response.json();

// Certified list prices, in micro-dollars per million tokens.
const prices = new Map();
for (const row of data.prices) {
  const special = ["batch", "plan", "setting", "scheduled", "decision_model"].some((key) => row[key]);
  if (special || row.pool !== "certified" || row.unit !== "per_million_tokens" || row.pricing_mode !== "market") continue;
  prices.set(row.model, { ...prices.get(row.model), [row.kind]: row.amount_micros / 1e6 });
}

// Open-weight chat models that take tool calls in the Certified pool.
const offered = data.models.filter((model) => {
  const certified = model.pools?.find((pool) => pool.pool === "certified");
  return (
    model.task === "chat" &&
    model.status === "live" &&
    model.license?.id !== "proprietary" &&
    !model.tags?.some((tag) => tag === "research" || tag === "nsfw") &&
    !/uncensor|abliterat/.test(model.id) &&
    certified?.supported_parameters.includes("tools") &&
    prices.get(model.id)?.language_input !== undefined &&
    prices.get(model.id)?.language_output !== undefined
  );
});
if (offered.length === 0) throw new Error("model list: no model to offer");

/** A model's thinking control as Pi's levels. A level mapped to null is not offered. */
function thinking(model) {
  if (!model.reasoning_effort) return { reasoning: false };
  const efforts = model.reasoning_effort === "on_off" ? ["none", "high"] : model.reasoning_levels;
  const effort = (level) => {
    const value = level === "off" ? "none" : level;
    return efforts.includes(value) ? value : null;
  };
  return {
    reasoning: true,
    thinkingLevelMap: Object.fromEntries(["off", ...LEVELS].map((level) => [level, effort(level)])),
  };
}

const models = offered
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((model) => {
    const price = prices.get(model.id);
    const control = thinking(model);
    return {
      type: "chat",
      id: model.id,
      name: model.name.replace(/^[^:]+: /, ""),
      input: model.modalities.input.filter((kind) => kind === "text" || kind === "image"),
      contextWindow: model.limits.context_tokens,
      maxTokens: Math.min(model.limits.max_output_tokens, OUTPUT_CEILING, model.limits.context_tokens),
      cost: {
        input: price.language_input,
        output: price.language_output,
        cacheRead: price.language_input_cached ?? price.language_input,
        cacheWrite: price.language_input,
      },
      ...control,
      // The API has no `store` field.
      compat: { supportsStore: false, ...(control.reasoning ? { supportsReasoningEffort: true } : {}) },
    };
  });

await writeFile(new URL("../models.json", import.meta.url), `${JSON.stringify(models, null, 2)}\n`);
console.log(`${models.length} models written`);
