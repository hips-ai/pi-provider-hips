// Turns HIPS's public model and price list into Pi's models. The extension reads the list at start;
// scripts/update-models.mjs writes the copy shipped for when it cannot be read.
export const LIST_URL = "https://hips.com/api/models";

const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
// The most output asked for in one request: HIPS counts the requested output against the tokens per minute.
const OUTPUT_CEILING = 32_000;
// Where a model has a Certified pool, requests are pinned to it with fallback off.
const CERTIFIED = { "x-hips-pool": "certified", "x-hips-fallback": "false" };

// A preview model answers calls too.
const served = (model) => model.status === "live" || model.status === "preview";
const certified = (model) => model.pools?.some((pool) => pool.pool === "certified");
// The catalog names the route a model's tool loops keep their thinking on.
const onMessages = (model) => model.agents?.agents?.opencode?.route === "/v1/messages";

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

// Image models. The host sends a prompt and reference images, never a mask.
const needs = (model, task) =>
  Object.entries(model.options ?? {})
    .filter(([, option]) => option.required && (option.tasks?.includes(task) ?? true))
    .map(([name]) => name);
const can = (model, task) => needs(model, task).every((name) => ["prompt", "image", "aspect_ratio"].includes(name));
const generates = (model) => model.task === "image_generation" && can(model, "image_generation");
const edits = (model) => Boolean(model.options?.image) && (model.options.image.tasks?.includes("image_edit") ?? true) && can(model, "image_edit");

/** The chat and image models of one public list (its `data`). Throws where it offers no chat model. */
export function modelsFrom(data) {
  // List prices in dollars per million tokens, by model and pool.
  const prices = new Map();
  for (const row of data.prices) {
    const special = ["batch", "plan", "setting", "scheduled", "decision_model"].some((key) => row[key]);
    if (special || row.unit !== "per_million_tokens" || row.pricing_mode !== "market") continue;
    const key = `${row.model} ${row.pool ?? ""}`;
    prices.set(key, { ...prices.get(key), [row.kind]: row.amount_micros / 1e6 });
  }
  const priceOf = (model) => ["certified", "", "community"].map((pool) => prices.get(`${model.id} ${pool}`)).find(Boolean);

  // Every chat model that takes tool calls.
  const offered = data.models.filter(
    (model) =>
      model.task === "chat" &&
      served(model) &&
      model.pools?.some((pool) => pool.supported_parameters?.includes("tools")) &&
      priceOf(model)?.language_input !== undefined &&
      priceOf(model)?.language_output !== undefined,
  );
  if (offered.length === 0) throw new Error("model list: no model to offer");

  const models = offered
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((model) => {
      const price = priceOf(model);
      const control = thinking(model);
      const messages = onMessages(model);
      return {
        type: "chat",
        id: model.id,
        name: model.name.replace(/^[^:]+: /, ""),
        ...(messages ? { api: "anthropic-messages", baseUrl: "https://ai.hips.com" } : {}),
        input: model.modalities.input.filter((kind) => kind === "text" || kind === "image"),
        contextWindow: model.limits.context_tokens,
        maxTokens: Math.min(model.limits.max_output_tokens, OUTPUT_CEILING, model.limits.context_tokens),
        cost: {
          input: price.language_input,
          output: price.language_output,
          cacheRead: price.language_input_cached ?? price.language_input,
          cacheWrite: price.language_input_cache_write ?? price.language_input,
        },
        ...(certified(model) ? { headers: CERTIFIED } : {}),
        ...control,
        compat: messages
          ? // The Messages route takes adaptive thinking and refuses per-tool eager streaming.
            { supportsEagerToolInputStreaming: false, ...(control.reasoning ? { forceAdaptiveThinking: true } : {}) }
          : // The API has no `store` field.
            { supportsStore: false, ...(control.reasoning ? { supportsReasoningEffort: true } : {}) },
      };
    });

  const images = data.models
    .filter((model) => served(model) && ["image_generation", "image_edit"].includes(model.task))
    .filter((model) => generates(model) || edits(model))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((model) => ({
      type: "image",
      id: model.id,
      name: model.name.replace(/^[^:]+: /, ""),
      api: "hips-images",
      baseUrl: "https://ai.hips.com/v1",
      input: edits(model) ? ["text", "image"] : ["text"],
      output: ["image"],
      // Billed per image, not per token.
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      ...(certified(model) ? { headers: CERTIFIED } : {}),
    }));

  return [...models, ...images];
}
