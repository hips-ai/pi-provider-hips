import { readFileSync } from "node:fs";

import { LIST_URL, modelsFrom } from "../lib/catalog.js";

// Pi waits for the extension, so a slow list must not hold up its start.
const LIST_TIMEOUT_MS = 4_000;

/** Today's models from HIPS's public list; the shipped copy where it cannot be read or Pi is offline. */
async function currentModels() {
  if (!process.env.PI_OFFLINE) {
    try {
      const response = await fetch(LIST_URL, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
      if (response.ok) return modelsFrom((await response.json()).data);
    } catch {
      // Unreachable or unreadable: the shipped copy serves.
    }
  }
  return JSON.parse(readFileSync(new URL("../models.json", import.meta.url), "utf8"));
}

/** The media type of a base64 image, read from its first bytes. */
function mimeOf(data) {
  if (data.startsWith("/9j/")) return "image/jpeg";
  if (data.startsWith("UklGR")) return "image/webp";
  return "image/png";
}

/** Makes or edits images on HIPS's image routes: reference images in the input make it an edit. */
async function generateImages(model, context, options) {
  const result = { api: model.api, provider: model.provider, model: model.id, output: [], stopReason: "stop", timestamp: Date.now() };
  try {
    if (!options?.apiKey) throw new Error("No API key for provider: hips");
    const prompt = context.input.filter((item) => item.type === "text").map((item) => item.text).join("\n");
    const images = context.input.filter((item) => item.type === "image");
    const fields = {
      model: model.id,
      ...(prompt ? { prompt } : {}),
      ...(options.aspectRatio ? { aspect_ratio: options.aspectRatio } : {}),
      ...(options.size ? { resolution: options.size } : {}),
    };
    const headers = Object.fromEntries(
      Object.entries({ authorization: `Bearer ${options.apiKey}`, ...model.headers, ...options.headers }).filter(([, value]) => value != null),
    );
    let body;
    if (images.length > 0) {
      body = new FormData();
      for (const [name, value] of Object.entries(fields)) body.append(name, value);
      for (const [index, image] of images.entries()) {
        const blob = new Blob([Buffer.from(image.data, "base64")], { type: image.mimeType });
        body.append(images.length > 1 ? "image[]" : "image", blob, `image-${index + 1}.${image.mimeType.split("/")[1]}`);
      }
    } else {
      headers["content-type"] = "application/json";
      body = JSON.stringify(fields);
    }
    const route = images.length > 0 ? "edits" : "generations";
    const response = await (options.fetch ?? fetch)(`${model.baseUrl}/images/${route}`, { method: "POST", headers, body, signal: options.signal });
    if (!response.ok) throw new Error(`HIPS images returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
    const { data } = await response.json();
    result.output = (data ?? []).filter((entry) => entry.b64_json).map((entry) => ({ type: "image", data: entry.b64_json, mimeType: mimeOf(entry.b64_json) }));
    if (result.output.length === 0) throw new Error("HIPS images returned no image");
  } catch (error) {
    result.stopReason = options?.signal?.aborted ? "aborted" : "error";
    result.errorMessage = error instanceof Error ? error.message : String(error);
  }
  return result;
}

export default async function hips(pi) {
  pi.registerProvider("hips", {
    name: "HIPS",
    baseUrl: "https://ai.hips.com/v1",
    apiKey: "$HIPS_API_KEY",
    api: "openai-completions",
    models: await currentModels(),
    images: { "hips-images": { generateImages } },
  });
}
