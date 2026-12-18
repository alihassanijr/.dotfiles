import type { Api, Model } from "@earendil-works/pi-ai";
import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

type ChatModel = Model<Api>;

export interface ProviderSettings {
  discoverModels?: boolean;
  defaultReasoning?: boolean;
  baseUrl?: string;
  api?: Api;
  compat?: ChatModel["compat"];
  models?: (Partial<ChatModel> & { id: string })[];
}

function limit(fallback: number, ...values: unknown[]): number {
  return values.find((value): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0) ?? fallback;
}

// Only accept descriptive metadata from the endpoint, never routing or auth fields.
function chatModel(provider: string, baseUrl: string, api: Api, id: string,
                   defaultReasoning: boolean, item: Record<string, unknown> = {}): ChatModel {
  return {
    provider, baseUrl, api, id,
    name: typeof item.name === "string" && item.name.trim() ? item.name : id,
    reasoning: typeof item.reasoning === "boolean" ? item.reasoning : defaultReasoning,
    input: Array.isArray(item.input) && item.input.includes("image") ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    // Pi's models.json defaults when the server supplies only IDs.
    contextWindow: limit(128000, item.context_length, item.context_window, item.max_input_tokens,
                         item.max_model_len, item.contextWindow),
    maxTokens: limit(16384, item.max_output_tokens, item.max_completion_tokens, item.max_tokens,
                     item.maxTokens),
  };
}

export function discovery(provider: string, settings: () => ProviderSettings | undefined,
                          request = fetch): ProviderConfig {
  return {
    async refreshModels({ allowNetwork, credential, signal, stored, publish, baseUrl }) {
      const config = settings();
      if (config?.discoverModels !== true || !config.api || !baseUrl || config.baseUrl !== baseUrl) {
        throw new Error(`${provider}: check discoverModels, api and baseUrl, then /reload.`);
      }

      const { api } = config;
      const defaultReasoning = config.defaultReasoning === true;
      const models = new Map<string, ChatModel>();

      // Pi runs this offline phase first. A failed live refresh leaves this list in place.
      if (!allowNetwork) {
        for (const model of stored?.models ?? []) {
          if (model.type !== undefined && model.type !== "chat") continue;
          if (model.provider === provider && model.api === api && model.baseUrl === baseUrl) {
            models.set(model.id, model);
          }
        }
      } else {
        if (credential?.type !== "api_key" || !credential.key) {
          throw new Error(`${provider}: model discovery requires an API key.`);
        }

        const url = new URL(baseUrl);
        if (url.username || url.password || url.search || url.hash) {
          throw new Error(`${provider}: use a base URL without credentials, query or fragment.`);
        }
        const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
        if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
          throw new Error(`${provider}: model discovery requires HTTPS or loopback HTTP.`);
        }
        url.pathname = url.pathname.replace(/\/+$/, "") + "/models";

        const response = await request(url, {
          headers: { Authorization: `Bearer ${credential.key}` },
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error(`${provider}: /models returned HTTP ${response.status}`);

        const body = await response.json() as { data?: unknown } | null;
        const entries = Array.isArray(body) ? body : body?.data;
        if (!Array.isArray(entries)) throw new Error(`${provider}: invalid /models response.`);

        for (const entry of entries) {
          const item = typeof entry === "string" ? { id: entry } : entry;
          const id = item?.id;
          if (typeof id !== "string" || !id.trim() || models.has(id)) continue;
          models.set(id, chatModel(provider, baseUrl, api, id, defaultReasoning, item));
        }

        if (!models.size) throw new Error(`${provider}: /models returned no usable IDs.`);
        await publish({ persist: { models: [...models.values()] } });
      }

      // Apply local definitions after caching. Pi applies modelOverrides last.
      for (const entry of config.models ?? []) {
        const base = models.get(entry.id) ??
          chatModel(provider, baseUrl, api, entry.id, defaultReasoning);
        models.set(entry.id, { ...base, ...entry });
      }
      return [...models.values()].map(model => ({ ...model, compat: model.compat ?? config.compat }));
    },
  };
}
