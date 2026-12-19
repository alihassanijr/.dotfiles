// Saved prompts: a key in the composer appends the draft to a list kept per working directory,
// outside the session tree, so moving in /tree or starting a new session keeps it. /saved-prompts
// picks one back into the composer.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";

const DefaultKey = "ctrl+s";
const DefaultLimit = 20;
const MaxLimit = 10_000;
// In Pi's session directory, beside the session files: per working directory.
const FileName = "saved-prompts.json";

// config.json beside this file: `savePromptKey`, `savedPromptLimit`.
function readConfig(): { key: KeyId; limit: number } {
  let config: { savePromptKey?: unknown; savedPromptLimit?: unknown } = {};
  try {
    config = JSON.parse(fs.readFileSync(fileURLToPath(new URL("./config.json", import.meta.url)),
      "utf8"));
  } catch {
    // No config, or an unreadable one: the defaults.
  }
  const key = typeof config.savePromptKey === "string" && config.savePromptKey.trim() ?
    config.savePromptKey.trim() as KeyId : DefaultKey;
  const limit = typeof config.savedPromptLimit === "number" &&
    Number.isFinite(config.savedPromptLimit) ?
    Math.max(1, Math.min(MaxLimit, Math.floor(config.savedPromptLimit))) : DefaultLimit;
  return { key, limit };
}

function savedFile(ctx: ExtensionContext): string | undefined {
  const dir = ctx.sessionManager.getSessionDir();
  return dir ? path.join(dir, FileName) : undefined;
}

// Saved prompts, oldest first.
function readSaved(file: string): string[] {
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { prompts?: unknown };
    return Array.isArray(saved.prompts) ?
      saved.prompts.filter((prompt): prompt is string => typeof prompt === "string") : [];
  } catch {
    return [];
  }
}

export function registerSavedPrompts(pi: ExtensionAPI): void {
  const { key, limit } = readConfig();

  pi.registerShortcut(key, {
    description: "Save the draft to the saved prompts (/saved-prompts brings one back)",
    handler: async (ctx) => {
      const draft = ctx.ui.getEditorText();
      const file = savedFile(ctx);
      if (!draft.trim()) return ctx.ui.notify("Nothing to save: the composer is empty.", "info");
      if (!file) return ctx.ui.notify("This session is not saved, so it has no place to keep " +
        "saved prompts.", "warning");
      // A prompt saved again moves to the newest place instead of appearing twice.
      const saved = readSaved(file).filter((prompt) => prompt !== draft);
      saved.push(draft);
      saved.splice(0, Math.max(0, saved.length - limit));
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, `${JSON.stringify({ prompts: saved }, null, 2)}\n`, { mode: 0o600 });
        ctx.ui.notify(`Prompt saved (${saved.length} of ${limit})`, "info");
      } catch (error) {
        ctx.ui.notify(`Could not save the prompt: ${String(error)}`, "error");
      }
    },
  });

  pi.registerCommand("saved-prompts", {
    description: "Pick a saved prompt into the composer",
    handler: async (_args, ctx) => {
      const file = savedFile(ctx);
      const saved = file ? readSaved(file).reverse() : [];
      if (!saved.length) return ctx.ui.notify(`No saved prompts yet: ${key} in the composer ` +
        "saves the draft.", "info");
      // One line each in the list; the whole prompt goes into the composer.
      const labels = saved.map((prompt, index) =>
        `${index + 1}. ${prompt.replace(/\s+/g, " ").slice(0, 200)}`);
      const choice = await ctx.ui.select("Saved prompts (newest first)", labels);
      const index = choice === undefined ? -1 : labels.indexOf(choice);
      if (index >= 0) ctx.ui.setEditorText(saved[index]);
    },
  });
}
