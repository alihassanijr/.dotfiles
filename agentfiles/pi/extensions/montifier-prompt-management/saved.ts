// Saved prompts: a key in the composer appends the draft to a list kept per working directory,
// outside the session tree, so moving in /tree or starting a new session keeps it. The picker
// shortcut and /saved-prompts both bring a prompt back into the composer.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DynamicBorder, type ExtensionAPI, type ExtensionContext, getSelectListTheme,
} from "@earendil-works/pi-coding-agent";
import {
  Container, type KeyId, matchesKey, SelectList, stripTerminalSequences, Text,
} from "@earendil-works/pi-tui";

const DefaultSaveKey = "ctrl+s";
const DefaultOpenKey = "ctrl+shift+s";
const DefaultLimit = 20;
const MaxLimit = 10_000;
// In Pi's session directory, beside the session files: per working directory.
const FileName = "saved-prompts.json";

function configuredKey(value: unknown, fallback: KeyId): KeyId {
  return typeof value === "string" && value.trim() ? value.trim() as KeyId : fallback;
}

// config.json beside this file: `savePromptKey`, `openSavedPromptsKey`, `savedPromptLimit`.
function readConfig(): { saveKey: KeyId; openKey: KeyId; limit: number } {
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(fs.readFileSync(fileURLToPath(new URL("./config.json", import.meta.url)),
      "utf8"));
  } catch {
    // No config, or an unreadable one: the defaults.
  }
  const saveKey = configuredKey(config.savePromptKey, DefaultSaveKey);
  const openKey = configuredKey(config.openSavedPromptsKey, DefaultOpenKey);
  const limit = typeof config.savedPromptLimit === "number" &&
    Number.isFinite(config.savedPromptLimit) ?
    Math.max(1, Math.min(MaxLimit, Math.floor(config.savedPromptLimit))) : DefaultLimit;
  return { saveKey, openKey, limit };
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

function writeSaved(file: string, prompts: string[]): void {
  fs.writeFileSync(file, `${JSON.stringify({ prompts }, null, 2)}\n`, { mode: 0o600 });
}

type PromptChoice = { action: "restore" | "delete"; index: number };

async function pickPrompt(ctx: ExtensionContext, labels: string[], selected: number):
  Promise<PromptChoice | undefined> {
  const title = "Saved prompts (newest first)";
  if (ctx.mode !== "tui") {
    const choice = await ctx.ui.select(title, labels);
    const index = choice === undefined ? -1 : labels.indexOf(choice);
    return index < 0 ? undefined : { action: "restore", index };
  }

  return ctx.ui.custom<PromptChoice | undefined>((tui, theme, keys, done) => {
    const items = labels.map((label, index) => ({ label, value: String(index) }));
    const list = new SelectList(items, 10, getSelectListTheme());
    list.setSelectedIndex(selected);
    list.onSelect = (item) => done({ action: "restore", index: Number(item.value) });
    list.onCancel = () => done(undefined);

    const panel = new Container();
    panel.addChild(new DynamicBorder());
    panel.addChild(new Text(theme.fg("accent", theme.bold(title)), 1, 0));
    panel.addChild(list);
    panel.addChild(new Text(theme.fg("dim",
      "↑↓ or j/k move   Enter restore   Delete/Backspace delete   Esc cancel"), 1, 0));
    panel.addChild(new DynamicBorder());

    return {
      capturesViewportInput: list.capturesViewportInput,
      render: (width: number) => panel.render(width),
      invalidate: () => panel.invalidate(),
      handleInput(data: string) {
        const item = list.getSelectedItem();
        if (!item) return;
        const index = Number(item.value);
        if (matchesKey(data, "delete") || matchesKey(data, "backspace")) {
          return done({ action: "delete", index });
        }
        if (data === "j" || keys.matches(data, "tui.select.down")) list.setSelectedIndex(index + 1);
        else if (data === "k" || keys.matches(data, "tui.select.up")) list.setSelectedIndex(index - 1);
        else list.handleInput(data);
        tui.requestRender();
      },
    };
  }, { blocked: { kind: "question", message: title } });
}

export function registerSavedPrompts(pi: ExtensionAPI): void {
  const { saveKey, openKey, limit } = readConfig();

  pi.registerShortcut(saveKey, {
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
        writeSaved(file, saved);
        ctx.ui.notify(`Prompt saved (${saved.length} of ${limit})`, "info");
      } catch (error) {
        ctx.ui.notify(`Could not save the prompt: ${String(error)}`, "error");
      }
    },
  });

  async function openSavedPrompts(ctx: ExtensionContext): Promise<void> {
    const file = savedFile(ctx);
    let saved = file ? readSaved(file).reverse() : [];
    if (!file || !saved.length) return ctx.ui.notify(`No saved prompts yet: ${saveKey} in the ` +
      "composer saves the draft.", "info");

    let selected = 0;
    while (saved.length) {
      // One line each in the list; the whole prompt goes into the composer.
      const labels = saved.map((prompt, index) =>
        `${index + 1}. ${stripTerminalSequences(prompt).replace(/\s+/g, " ").slice(0, 200)}`);
      const choice = await pickPrompt(ctx, labels, selected);
      if (!choice) return;
      selected = choice.index;
      const prompt = saved[selected];
      if (choice.action === "restore") return ctx.ui.setEditorText(prompt);
      if (!await ctx.ui.confirm("Delete saved prompt?", labels[selected])) continue;

      // Another session may have saved a prompt while the picker was open. Match the full text
      // in the current, oldest-first file, not the displayed row number or truncated label.
      const current = readSaved(file);
      const index = current.indexOf(prompt);
      if (index < 0) return ctx.ui.notify("Saved prompt not found. Nothing deleted.", "warning");
      current.splice(index, 1);
      try {
        writeSaved(file, current);
      } catch (error) {
        return ctx.ui.notify(`Could not delete the prompt: ${String(error)}`, "error");
      }
      saved = current.reverse();
    }
  }

  const description = "Pick a saved prompt into the composer";
  pi.registerShortcut(openKey, { description, handler: openSavedPrompts });
  pi.registerCommand("saved-prompts", {
    description,
    handler: (_args, ctx) => openSavedPrompts(ctx),
  });
}
