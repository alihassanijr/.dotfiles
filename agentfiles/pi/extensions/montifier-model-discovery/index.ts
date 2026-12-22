import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { discovery, type ProviderSettings } from "./discovery.ts";

function providers(): Record<string, ProviderSettings> {
  try {
    const text = readFileSync(join(getAgentDir(), "models.json"), "utf8");
    return JSON.parse(text.replace(/^\uFEFF/, "")).providers ?? {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    // A JSON parse error can contain snippets of credentials.
    throw new Error("Model discovery: cannot read models.json as JSON.");
  }
}

export default function modelDiscovery(pi: ExtensionAPI): void {
  for (const [id, settings] of Object.entries(providers())) {
    if (settings?.discoverModels !== true) continue;

    pi.registerProvider(id, discovery(id, () => providers()[id]));
  }
}
