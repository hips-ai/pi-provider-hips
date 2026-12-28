import { readFileSync } from "node:fs";

export default function hips(pi) {
  pi.registerProvider("hips", {
    name: "HIPS",
    baseUrl: "https://ai.hips.com/v1",
    apiKey: "$HIPS_API_KEY",
    api: "openai-completions",
    // The Certified pool, with fallback off.
    headers: { "x-hips-pool": "certified", "x-hips-fallback": "false" },
    models: JSON.parse(readFileSync(new URL("../models.json", import.meta.url), "utf8")),
  });
}
