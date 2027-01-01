// Writes models.json, the list shipped for when HIPS's cannot be read.
import { writeFile } from "node:fs/promises";

import { LIST_URL, modelsFrom } from "../lib/catalog.js";

const response = await fetch(process.argv[2] ?? LIST_URL);
if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
const models = modelsFrom((await response.json()).data);

await writeFile(new URL("../models.json", import.meta.url), `${JSON.stringify(models, null, 2)}\n`);
const images = models.filter((model) => model.type === "image").length;
console.log(`${models.length - images} chat and ${images} image models written`);
