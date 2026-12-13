// Memory extension for pi: notes from earlier sessions, put into the system prompt as the
// `user_memory` section. Refresh it and the companion `tmnt_skill` section after compaction.
// No npm dependencies beyond Pi's own modules.
//
// Scopes
//   GLOBAL   every session      <agent dir>/memory/<layer>/MEMORY.md, memory/*.md
//   PROJECT  by project NAME    <agent dir>/memory-projects/<name>/MEMORY.md, memory/*.md
//   PATH     by working dir     <agent dir>/memory-paths/<mangled cwd>/MEMORY.md, memory/*.md
//
// A layer is one directory under <agent dir>/memory, linked there by a dotfiles repo's installer.
// Only GLOBAL uses layers. PROJECT roots can be linked individually or local. PATH stays local.
// Projects are selected by name, not by cwd. `/project base feature` loads both in order;
// feature wins on conflicts between the two. Clones on the same machine share their memory.
//
// Index format (MEMORY.md): lines above the first heading are ignored (they hold another
// agent's scope rules), then `# Heading` sections of `- [Title](relative/path.md) hook` lines.
// Entries under a heading containing "ALWAYS READ" are inlined in full; the rest are listed with
// their path and read on demand.

import * as fs from "node:fs";
import * as path from "node:path";
import { contentText, StringEnum } from "@earendil-works/pi-ai";
import { Container, Text, TruncatedText } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
  withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { plain } from "../../shared/review-panel/panel.ts";
import { extensionColor } from "../../shared/theme.ts";
import { type FocusRequest, MemoryApprovals, type PolicyRequest } from "./approval.ts";
import { showPreview } from "./preview.ts";
import { EmptyIndex, EntryLine, HeadingLine, saveMemory } from "./save.ts";
import { IndexName, localRoot, pathName, ProjectName } from "./storage.ts";
import { branchUsesTmnt, readTmnt, tmntRequest } from "./tmnt.ts";

interface Budget {
  remaining: number;
}

const SectionName = "user_memory";
const FlagName = "project";
const EntryType = "memory-project";
// Bytes of ALWAYS READ files inlined per session. Entries past it stay listed with their path.
const InlineBudgetBytes = 48 * 1024;

// Machine-local memory directory of one working directory.
function pathMemoryDir(cwd: string): string {
  return path.join(getAgentDir(), "memory-paths", pathName(cwd));
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

// Subdirectory names, symlinked ones included, sorted so the prompt text is stable.
function listDirs(dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => !name.startsWith(".") && isDirectory(path.join(dir, name))).sort();
}

function readWithin(filePath: string, budget: Budget): string | undefined {
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf-8");
  } catch {
    return undefined;
  }
  const size = Buffer.byteLength(text);
  if (size > budget.remaining) return undefined;
  budget.remaining -= size;
  return text.trim();
}

// One memory directory rendered for the prompt: its index with absolute paths, then the full
// text of its ALWAYS READ files. Keep the load status even when there is no text to inject.
function renderIndex(rootDir: string, budget: Budget): { text?: string; status: string } {
  let indexText: string;
  try {
    indexText = fs.readFileSync(path.join(rootDir, IndexName), "utf-8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") return { status: `cannot read ${IndexName} (${code})` };
    return { status: isDirectory(rootDir) ? `missing ${IndexName}` : "missing directory" };
  }

  const listed: string[] = [];
  const inlined: string[] = [];
  let seenHeading = false;
  let alwaysRead = false;
  let entryCount = 0;

  for (const line of indexText.split("\n")) {
    const heading = HeadingLine.exec(line);
    if (heading) {
      seenHeading = true;
      alwaysRead = /always read/i.test(heading[1]);
      listed.push(line);
      continue;
    }
    if (!seenHeading) continue;

    const entry = EntryLine.exec(line);
    if (!entry) {
      listed.push(line);
      continue;
    }
    const [, title, target, hook] = entry;
    const filePath = path.resolve(rootDir, target);
    listed.push(`- ${title} (${filePath}) ${hook}`.trimEnd());
    entryCount += 1;
    if (alwaysRead) {
      const body = readWithin(filePath, budget);
      if (body !== undefined) {
        inlined.push(`<memory_file path="${filePath}">\n${body}\n</memory_file>`);
      }
    }
  }

  if (entryCount === 0) return { status: "no indexed entries" };
  return {
    text: [listed.join("\n").trim(), ...inlined].join("\n\n"),
    status: `${entryCount} indexed, ${inlined.length} inlined`,
  };
}

function projectMemoryRoot(): string {
  return path.join(getAgentDir(), "memory-projects");
}

// Only explicit project selection offers setup. Loading saved names or compacting never writes.
async function offerProjectSetup(names: string[], ctx: ExtensionContext): Promise<void> {
  if (ctx.mode !== "tui") return;
  const missing = names.map((name) => path.join(projectMemoryRoot(), name)).filter((dir) =>
    !isDirectory(path.join(dir, "memory")) || !fs.existsSync(path.join(dir, IndexName)));
  if (!missing.length) return;

  const message = `Create missing memory/ and ${IndexName} under:\n${missing.join("\n")}\n` +
    "Existing files stay intact. Choose No to select the projects without creating anything.";
  if (!await ctx.ui.confirm("Initialize project memory?", message)) return;

  for (const dir of missing) {
    try {
      const root = localRoot(getAgentDir(), "PROJECT", path.basename(dir));
      fs.mkdirSync(path.join(root, "memory"), { recursive: true, mode: 0o700 });
      const index = path.join(root, IndexName);
      if (!fs.existsSync(index)) {
        fs.writeFileSync(index, EmptyIndex, { flag: "wx", mode: 0o600 });
      }
    } catch (error) {
      ctx.ui.notify(`Could not initialize ${dir}: ${String(error)}`, "error");
    }
  }
}

function rulesText(projectRoot: string, pathDir: string, projects: string[]): string {
  const projectLine = projects.length > 0
    ? `Active projects (last wins): ${projects.join(", ")}. Indexes: ${projectRoot}/<name>/${IndexName}.`
    : `No project is active. When the user names one, read ${projectRoot}/<name>/${IndexName} if present.`;
  return [
    "Persistent memory from earlier sessions. Three scopes. On conflict the most specific wins:",
    "PATH, then PROJECT, then GLOBAL.",
    "- GLOBAL: every session. Only GLOBAL uses layers.",
    "- PROJECT: selected names across local clones; later projects override earlier ones.",
    "  Each project can be local or linked to a tracked directory. Check the destination before saving.",
    "- PATH: this working directory only, machine-local.",
    projectLine,
    "",
    "Reading",
    '- Entries under "ALWAYS READ" are inlined below as <memory_file> blocks. Treat them as read.',
    "  They are rules, not background.",
    "- Every other entry: read its file before work that touches its topic.",
    "- A memory records what was true when written. If it names a file, function or flag, check",
    "  that it still exists before relying on it.",
    "",
    "Writing",
    "- Use save_memory for notes and updates. Its preview owns approval; don't ask again in chat.",
    "  GLOBAL and ALWAYS READ require a fresh yes. Ordinary PROJECT and PATH saves may use a",
    "  session grant for that target. Only ordinary PATH can auto-save in auto-run.",
    "  Never bypass a refusal with other tools. Ask explicitly before deleting any memory.",
    "- Report success only with the verified scope, note and index paths returned by save_memory.",
    "  If it fails, report the error and any partial save. Never silently retry at another scope.",
    "- Use the requested scope. Never substitute PATH if PROJECT is missing, denied or unclear.",
    "  For PROJECT use the named project or the sole active one. Otherwise ask which project;",
    "  read precedence does not choose the write target. A project selection is not consent.",
    `- PROJECT root: ${projectRoot}/<name>/ (one project, not the list).`,
    `- PATH root: ${pathDir}/. Only default to PATH and offer promotion if no scope was given.`,
    `- Under the chosen root, save one fact in memory/<kebab-name>.md and index it in ${IndexName}.`,
    "  Use the existing slug for updates; read the old note first and set replace: true.",
    `- ${IndexName} needs a heading first ("# ALWAYS READ" or "# Context-dependent"); lines above`,
    "  the first heading are ignored. Entry line: `- [Title](memory/<file>.md) one-line hook`.",
    "- File: frontmatter with name, description and metadata.type (user | feedback | project |",
    "  reference), then the fact. For feedback and project add **Why:** and **How to apply:**.",
    "- Save only what changes behaviour in a later session and holds across sessions. Not task",
    "  status, not what the repo already records. Update instead of duplicating; when a memory",
    "  turns out wrong, say so and use the same approval rules to correct it.",
  ].join("\n");
}

function buildSection(cwd: string, projects: string[]): {
  section: string;
  projectDetails: string[];
} {
  const memoryRoot = path.join(getAgentDir(), "memory");
  const layers = listDirs(memoryRoot);
  const pathDir = pathMemoryDir(cwd);
  const budget: Budget = { remaining: InlineBudgetBytes };
  const projectRoot = projectMemoryRoot();
  const parts: string[] = [rulesText(projectRoot, pathDir, projects)];

  for (const layer of layers) {
    const { text } = renderIndex(path.join(memoryRoot, layer), budget);
    if (text) parts.push(`## GLOBAL, layer ${layer}\n${text}`);
  }
  const projectDetails: string[] = [];
  for (const project of projects) {
    const dir = path.join(projectRoot, project);
    const { text, status } = renderIndex(dir, budget);
    const missing = isDirectory(path.join(dir, "memory")) ? "" : "; missing memory/";
    const detail = `${dir}: ${status}${missing}`;
    projectDetails.push(detail);
    parts.push(`## PROJECT ${project}\n${detail}${text ? `\n${text}` : ""}`);
  }
  const { text } = renderIndex(pathDir, budget);
  if (text) parts.push(`## PATH ${cwd}\n${text}`);

  const available = listDirs(projectRoot);
  if (available.length > 0) parts.push(`Project directories: ${available.join(", ")}.`);
  return { section: parts.join("\n\n"), projectDetails };
}

// `none` clears the entire list. Reject an invalid list rather than applying part of it.
function parseProjects(text: string): string[] | undefined {
  const names = text.trim().split(/\s+/);
  if (names.length === 1 && names[0] === "none") return [];
  if (names.some((name) => name === "none" || !ProjectName.test(name))) return undefined;
  return new Set(names).size === names.length ? names : undefined;
}

// The `--project` flag wins; otherwise the last `/project` choice saved in this session.
function startProjects(pi: ExtensionAPI, ctx: ExtensionContext): string[] {
  const flagged = pi.getFlag(FlagName);
  if (typeof flagged === "string") {
    const selected = parseProjects(flagged);
    if (selected) return selected;
    if (ctx.hasUI) ctx.ui.notify(`Invalid --project list: ${flagged}`, "error");
    return [];
  }

  let saved: string[] = [];
  for (const entry of ctx.sessionManager.getEntries()) {
    if (entry.type === "custom" && entry.customType === EntryType) {
      const name = (entry.data as { name?: unknown } | undefined)?.name;
      saved = typeof name === "string" ? parseProjects(name) ?? [] : [];
    }
  }
  return saved;
}

/** Registers the `--project` flag, `/project`, `/memory`, and the `user_memory` prompt section. */
export default function memory(pi: ExtensionAPI): void {
  const approvals = new MemoryApprovals();
  let lifetime = new AbortController();
  let projects: string[] = [];
  let section = "";
  let projectDetails: string[] = [];
  let skill = "";
  let useTmnt = true;
  let stopRequestPatch: (() => void) | undefined;
  const promptSections = () => ({
    [SectionName]: section,
    tmnt_skill: useTmnt ? skill : "TMNT mode is off at the user's request.",
  });

  // Keep prompt text stable between session start, project changes, saves and compactions.
  const rebuild = (ctx: ExtensionContext): void => {
    try {
      ({ section, projectDetails } = buildSection(ctx.cwd, projects));
    } catch (error) {
      // Memory must not take the session down. Load nothing and say so, never half of it.
      section = "";
      projectDetails = ["memory failed to load"];
      if (ctx.hasUI) ctx.ui.notify(`memory: failed to load (${String(error)})`, "error");
    }
    if (ctx.hasUI) ctx.ui.setStatus("memory", projects.length ? `mem: ${projects.join(", ")}` : undefined);
  };

  pi.registerFlag(FlagName, {
    description: 'Project names in order, last wins (e.g. --project "dotfiles tooling")',
    type: "string",
  });

  const refresh = (ctx: ExtensionContext): void => {
    rebuild(ctx);
    skill = readTmnt(ctx);
    useTmnt = branchUsesTmnt(ctx);
  };

  pi.on("session_shutdown", () => {
    lifetime.abort();
    approvals.clear();
  });
  pi.on("session_start", async (event, ctx) => {
    lifetime.abort();
    lifetime = new AbortController();
    approvals.clear();
    projects = startProjects(pi, ctx);
    if (event.reason === "startup" && typeof pi.getFlag(FlagName) === "string") {
      await offerProjectSetup(projects, ctx);
    }
    refresh(ctx);
  });
  pi.on("session_tree", (_event, ctx) => { useTmnt = branchUsesTmnt(ctx); });

  pi.on("session_compact", (_event, ctx) => {
    refresh(ctx);
    // An automatic continuation can make several requests before the next before_agent_start.
    // Replace only our latest section values in those requests; preserve tool and prompt deltas.
    stopRequestPatch?.();
    stopRequestPatch = pi.on("context_with_system", ({ messages }) => {
      const updated = messages.slice();
      for (const [name, body] of Object.entries(promptSections())) {
        const latest = updated.findLastIndex((msg) => msg.role === "system" &&
          msg.sections !== undefined && Object.hasOwn(msg.sections, name));
        const index = Math.max(0, latest);
        const msg = updated[index];
        if (msg?.role !== "system") continue;
        const text = body ? `<${name}>\n${body}\n</${name}>` : null;
        if ((msg.sections?.[name] ?? null) !== text) {
          updated[index] = { ...msg, sections: { ...msg.sections, [name]: text } };
        }
      }
      return { messages: updated };
    });
  });

  pi.on("before_agent_start", (event) => {
    stopRequestPatch?.();
    stopRequestPatch = undefined;
    if (event.messageType === "user") useTmnt = tmntRequest(event.prompt) ?? useTmnt;
    Object.assign(event.systemPromptOptions.sections, promptSections());
  });

  pi.registerTool({
    name: "save_memory",
    label: "Save memory",
    description: "Save and verify a scoped note and its MEMORY.md entry. PROJECT requires an " +
      "active project; GLOBAL requires an existing layer. No scope fallback.",
    exposure: "model-only",
    executionMode: "sequential",
    // The inline review owns the pending call. Don't echo its raw arguments in the transcript.
    renderShell: "self",
    renderCall: () => new Container(),
    renderResult(result, { expanded }, theme, context) {
      const text = plain(contentText(result.content));
      const pad = context.outputPad;
      if (context.isError) {
        const fg = extensionColor(theme, "memory.error", "error");
        return new Text(theme.style(`Memory: ${text}`, { fg }), pad, 0);
      }
      // Use the verified destination, including for older sessions and implicit project names.
      const receipt = /^Verified (PROJECT|GLOBAL|PATH): (.+)\nIndex: .+$/.exec(text);
      if (!receipt || expanded) return new Text(text, pad, 0);
      const [, scope, note] = receipt;
      const project = scope === "PROJECT" ? path.basename(path.dirname(path.dirname(note))) : "";
      const layer = scope === "GLOBAL" ? context.args?.layer : "";
      const target = [scope, project, layer, path.basename(note)].filter(Boolean).join(" · ");
      const fg = extensionColor(theme, "memory.saved", "success");
      return new TruncatedText(theme.style(`✓ Memory saved · ${plain(target)}`, { fg }), pad, 0);
    },
    parameters: Type.Object({
      scope: StringEnum(["PROJECT", "PATH", "GLOBAL"] as const),
      project: Type.Optional(Type.String({ description: "Required if multiple projects are active" })),
      layer: Type.Optional(Type.String({ description: "GLOBAL only, e.g. dotfiles" })),
      slug: Type.String({ description: "Kebab-case filename stem, without .md" }),
      title: Type.String(),
      description: Type.String({ description: "One-line index hook" }),
      kind: StringEnum(["feedback", "project", "reference", "user"] as const),
      body: Type.String({ description: "Markdown without frontmatter" }),
      alwaysRead: Type.Optional(Type.Boolean({ description: "Default false; omit to keep section" })),
      replace: Type.Optional(Type.Boolean({ description: "Replace an existing note after reading it" })),
    }, { additionalProperties: false }),
    async execute(toolCallId, request, runSignal, _update, ctx) {
      const sessionId = ctx.sessionManager.getSessionId();
      const signal = runSignal ? AbortSignal.any([runSignal, lifetime.signal]) : lifetime.signal;
      const selected = projects;
      const verified = await saveMemory(request, {
        cwd: ctx.cwd,
        agentDir: getAgentDir(),
        projects: selected,
        layers: listDirs(path.join(getAgentDir(), "memory")),
        approvals,
        queue: withFileMutationQueue,
        policy: () => {
          signal.throwIfAborted();
          if (projects !== selected) throw new Error("Project selection changed during save.");
          const query: PolicyRequest = { sessionId };
          pi.events.emit("memory:policy", query);
          if (!query.policy) throw new Error("Memory save blocked: no live policy or tool decision.");
          return query.policy;
        },
        confirm: async (preview) => {
          if (ctx.mode === "tui") {
            const focus: FocusRequest = { sessionId, toolCallId, signal };
            pi.events.emit("memory:focus", focus);
            if (!focus.ready) throw new Error("Memory save blocked: permission-focus unavailable.");
            if (!await focus.ready) return "no";
          }
          return showPreview(ctx, preview, signal);
        },
      });
      rebuild(ctx);
      return { content: [{ type: "text", text: `Verified ${verified}` }], details: undefined };
    },
  });

  pi.registerCommand(FlagName, {
    description: "Show or replace the active project list (last wins; `none` clears it)",
    handler: async (args, ctx) => {
      const requested = args.trim();
      if (requested === "") {
        ctx.ui.notify(`projects (last wins): ${projects.join(" ") || "none"}`, "info");
        return;
      }
      const selected = parseProjects(requested);
      if (!selected) {
        ctx.ui.notify("Use distinct project names separated by spaces, or `none` alone.", "error");
        return;
      }
      await offerProjectSetup(selected, ctx);
      projects = selected;
      const names = projects.join(" ");
      // The existing session entry stores text; a single saved name is already a valid list.
      pi.appendEntry(EntryType, { name: names || null });
      rebuild(ctx);
      const notice = `Selected: ${names || "none"} (applies from the next prompt)`;
      ctx.ui.notify([notice, ...projectDetails].join("\n"), "info");
    },
  });

  pi.registerCommand("memory", {
    description: "Show which memory is loaded",
    handler: async (_args, ctx) => {
      const memoryRoot = path.join(getAgentDir(), "memory");
      const lines = [
        `global layers: ${listDirs(memoryRoot).join(", ") || "none"} (${memoryRoot})`,
        `projects at last refresh (last wins): ${projects.join(", ") || "none"}`,
        ...projectDetails,
        `path scope: ${pathMemoryDir(ctx.cwd)}`,
        `prompt section: ${Buffer.byteLength(section)} bytes`,
      ];
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
