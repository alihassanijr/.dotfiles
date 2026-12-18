// The quick report under Montifier's header and behind /info, in Pi's own startup format: context
// files, memory per scope, loaded skills (auto-loaded ones after them, one per line), extensions.
// settings.json sets `quietStartup: "header"`, so Pi's own list does not repeat it.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionContext, getAgentDir, type Theme } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { memoryLines, tilde } from "../../shared/memory-report.ts";

interface MemoryReport {
  loadDetails: string[];
  skills: string[];
}

const MemorySlot = Symbol.for("three-level-memory.report");

function memoryReport(): MemoryReport | undefined {
  const read = (globalThis as Record<symbol, unknown>)[MemorySlot];
  try {
    return typeof read === "function" ? read() as MemoryReport : undefined;
  } catch {
    return undefined;
  }
}

function extensionNames(packages: readonly unknown[]): string[] {
  let local: string[] = [];
  try {
    local = readdirSync(join(getAgentDir(), "extensions"), { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith(".") &&
        (entry.isDirectory() || entry.isSymbolicLink()) && entry.name !== "pi-permission-system")
      .map((entry) => entry.name);
  } catch {
    // No extensions directory: only packages.
  }
  const named = packages.map((item) => typeof item === "string" ? item :
    (item as { source?: string }).source ?? "").filter(Boolean)
    .map((source) => source.replace(/^npm:/, "").replace(/^git:github\.com\//, "")
      .replace(/@[0-9a-f]{40}$/, ""));
  return [...named, ...local.sort()];
}

// The instruction files in the system prompt: Pi tags each `<project_instructions path=...>`.
// Startup has no command context, whose prompt options would list them.
function contextFiles(ctx: ExtensionContext): string[] {
  let prompt = "";
  try {
    prompt = ctx.getSystemPrompt();
  } catch {
    return [];
  }
  return [...prompt.matchAll(/<project_instructions path="([^"]+)">/g)].map((match) => match[1]);
}

// Skills loaded on this branch: by `/skill:<name>`, whose message starts with Pi's
// `<skill name="...">` block (agent-session.ts:2399), or by the model reading a skill's SKILL.md.
function usedSkills(ctx: ExtensionContext, known: ReadonlySet<string>): Set<string> {
  const used = new Set<string>();
  for (const entry of ctx.sessionManager.getBranch() as unknown[]) {
    const message = (entry as { type?: string; message?: { role?: string; content?: unknown } })
      .type === "message" ? (entry as { message: { role?: string; content?: unknown } }).message :
      undefined;
    if (!message) continue;
    const parts = typeof message.content === "string" ?
      [{ type: "text", text: message.content }] :
      Array.isArray(message.content) ? message.content as Record<string, unknown>[] : [];
    for (const part of parts) {
      if (message.role === "user" && part.type === "text" && typeof part.text === "string") {
        const name = /^<skill name="([^"]+)"/.exec(part.text)?.[1];
        if (name) used.add(name);
      }
      if (message.role === "assistant" && part.type === "toolCall" && part.name === "read") {
        const file = (part.arguments as { path?: unknown } | undefined)?.path;
        const name = typeof file === "string" ? /([^/]+)\/SKILL\.md$/.exec(file)?.[1] : undefined;
        if (name && known.has(name)) used.add(name);
      }
    }
  }
  return used;
}

// `packages` is Pi's `packages` setting; `skills` the names of every skill Pi offers.
export function reportLines(theme: Theme, ctx: ExtensionContext, width: number,
  packages: readonly unknown[], skills: readonly string[]): string[] {
  const memory = memoryReport();
  const inner = Math.max(10, width - 2);
  // A comma-separated list wrapped under its header, as Pi lists them.
  const list = (items: string[], color: "dim" | "text") => wrapTextWithAnsi(
    theme.fg(color, items.join(", ")), inner).map((line) => `  ${line}`);
  const sections: string[][] = [];
  const add = (title: string, body: string[]) => {
    if (body.length) sections.push([theme.fg("mdHeading", `[${title}]`), ...body]);
  };
  add("Context", list(contextFiles(ctx).map(tilde), "dim"));
  add("Memory", memoryLines(theme, memory?.loadDetails ?? []).map((line) => `  ${line}`));
  // Loaded skills in the success color, the others dimmed: auto-loaded into the prompt, or
  // loaded on this branch by `/skill:` or a read.
  const loaded = new Set([...(memory?.skills ?? []), ...usedSkills(ctx, new Set(skills))]);
  // Loaded ones first, on their own line, then the rest.
  const sorted = [...skills].sort();
  const wrapped = (names: string[], color: "success" | "dim") => names.length ?
    wrapTextWithAnsi(names.map((name) => theme.fg(color, name)).join(theme.fg("dim", ", ")),
      inner).map((line) => `  ${line}`) : [];
  add("Skills", [
    ...wrapped(sorted.filter((name) => loaded.has(name)), "success"),
    ...wrapped(sorted.filter((name) => !loaded.has(name)), "dim"),
  ]);
  add("Extensions", list(extensionNames(packages), "dim"));
  return sections.flatMap((section, index) => index ? ["", ...section] : section);
}
