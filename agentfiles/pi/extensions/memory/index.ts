// Memory extension for pi: notes from earlier sessions, put into the system prompt as the
// `user_memory` section. The system prompt is sent again after a compaction, so memory
// survives it without a reload hook. No npm dependencies.
//
// Scopes
//   GLOBAL   every session      <agent dir>/memory/<layer>/MEMORY.md, memory/*.md
//   PROJECT  by project NAME    <agent dir>/memory/<layer>/projects/<name>/MEMORY.md, memory/*.md
//   PATH     by working dir     <agent dir>/memory-paths/<mangled cwd>/MEMORY.md, memory/*.md
//
// A layer is one directory under <agent dir>/memory, linked there by a dotfiles repo's installer.
// Nothing here names a layer: whatever is linked gets loaded. GLOBAL and PROJECT are tracked in
// git by their repos; PATH is machine-local. The project is chosen with `pi --project <name>` or
// `/project <name>`, never derived from the path, so every clone of a project shares it.
//
// Index format (MEMORY.md): lines above the first heading are ignored (they hold another
// agent's scope rules), then `# Heading` sections of `- [Title](relative/path.md) hook` lines.
// Entries under a heading containing "ALWAYS READ" are inlined in full; the rest are listed with
// their path and read on demand.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";

interface Budget {
  remaining: number;
}

const SectionName = "user_memory";
const FlagName = "project";
const EntryType = "memory-project";
const IndexName = "MEMORY.md";
// Bytes of ALWAYS READ files inlined per session. Entries past it stay listed with their path.
const InlineBudgetBytes = 48 * 1024;

const HeadingLine = /^#+\s+(.*)$/;
const EntryLine = /^\s*-\s*\[([^\]]+)\]\(([^)]+)\)\s*(.*)$/;
// Also keeps a project name from walking out of its directory.
const ProjectName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Machine-local memory directory of one working directory.
function pathMemoryDir(cwd: string): string {
  return path.join(getAgentDir(), "memory-paths", cwd.replace(/[^A-Za-z0-9]/g, "-"));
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
// text of its ALWAYS READ files. Undefined when there is no index or it lists nothing.
function renderIndex(rootDir: string, budget: Budget): string | undefined {
  let indexText: string;
  try {
    indexText = fs.readFileSync(path.join(rootDir, IndexName), "utf-8");
  } catch {
    return undefined;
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

  if (entryCount === 0) return undefined;
  return [listed.join("\n").trim(), ...inlined].join("\n\n");
}

function knownProjects(memoryRoot: string, layers: string[]): string[] {
  const names = new Set<string>();
  for (const layer of layers) {
    for (const name of listDirs(path.join(memoryRoot, layer, "projects"))) names.add(name);
  }
  return [...names].sort();
}

function rulesText(memoryRoot: string, pathDir: string, project: string | undefined): string {
  const projectLine = project
    ? `Active project: ${project}.`
    : "No project is active. When the user names one, read " +
      `${memoryRoot}/<layer>/projects/<name>/${IndexName} for every layer that has it.`;
  return [
    "Persistent memory from earlier sessions. Three scopes. On conflict the most specific wins:",
    "PATH, then PROJECT, then GLOBAL.",
    "- GLOBAL: every session. PROJECT: one project by NAME, across all of its clones. Both are",
    "  tracked in git by the user.",
    "- PATH: this working directory only. Machine-local.",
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
    "- NEVER create, edit or delete a GLOBAL or PROJECT memory without asking the user first and",
    "  getting a yes for that change.",
    `- New memories go to PATH scope: one fact per file, ${pathDir}/memory/<kebab-name>.md,`,
    `  plus one line in ${pathDir}/${IndexName}. Then ask whether to promote it.`,
    `- ${IndexName} needs a heading first ("# ALWAYS READ" or "# Context-dependent"); lines above`,
    "  the first heading are ignored. Entry line: `- [Title](memory/<file>.md) one-line hook`.",
    "- File: frontmatter with name, description and metadata.type (user | feedback | project |",
    "  reference), then the fact. For feedback and project add **Why:** and **How to apply:**.",
    "- Save only what changes behaviour in a later session and holds across sessions. Not task",
    "  status, not what the repo already records. Update instead of duplicating; when a memory",
    "  turns out wrong, say so and fix or remove it (ask first outside PATH scope).",
  ].join("\n");
}

function buildSection(cwd: string, project: string | undefined): string {
  const memoryRoot = path.join(getAgentDir(), "memory");
  const layers = listDirs(memoryRoot);
  const pathDir = pathMemoryDir(cwd);
  const budget: Budget = { remaining: InlineBudgetBytes };
  const parts: string[] = [rulesText(memoryRoot, pathDir, project)];

  for (const layer of layers) {
    const rendered = renderIndex(path.join(memoryRoot, layer), budget);
    if (rendered) parts.push(`## GLOBAL, layer ${layer}\n${rendered}`);
  }
  if (project) {
    for (const layer of layers) {
      const rendered = renderIndex(path.join(memoryRoot, layer, "projects", project), budget);
      if (rendered) parts.push(`## PROJECT ${project}, layer ${layer}\n${rendered}`);
    }
  }
  const pathRendered = renderIndex(pathDir, budget);
  if (pathRendered) parts.push(`## PATH ${cwd}\n${pathRendered}`);

  const projects = knownProjects(memoryRoot, layers);
  if (projects.length > 0) parts.push(`Projects with memory: ${projects.join(", ")}.`);
  return parts.join("\n\n");
}

// The `--project` flag wins; otherwise the last `/project` choice saved in this session.
function startProject(pi: ExtensionAPI, ctx: ExtensionContext): string | undefined {
  const flagged = pi.getFlag(FlagName);
  if (typeof flagged === "string" && ProjectName.test(flagged)) return flagged;

  let saved: string | undefined;
  for (const entry of ctx.sessionManager.getEntries()) {
    if (entry.type === "custom" && entry.customType === EntryType) {
      const name = (entry.data as { name?: unknown } | undefined)?.name;
      saved = typeof name === "string" && ProjectName.test(name) ? name : undefined;
    }
  }
  return saved;
}

/** Registers the `--project` flag, `/project`, `/memory`, and the `user_memory` prompt section. */
export default function memory(pi: ExtensionAPI): void {
  let project: string | undefined;
  let section = "";

  // Built once per session start or project change, so the prompt text stays stable (cached).
  const rebuild = (ctx: ExtensionContext): void => {
    try {
      section = buildSection(ctx.cwd, project);
    } catch (error) {
      // Memory must not take the session down. Load nothing and say so, never half of it.
      section = "";
      if (ctx.hasUI) ctx.ui.notify(`memory: failed to load (${String(error)})`, "error");
    }
    if (ctx.hasUI) ctx.ui.setStatus("memory", project ? `mem: ${project}` : "mem");
  };

  pi.registerFlag(FlagName, {
    description: "Project name whose memory to load (shared by all clones of the project)",
    type: "string",
  });

  pi.on("session_start", (_event, ctx) => {
    project = startProject(pi, ctx);
    rebuild(ctx);
  });

  pi.on("before_agent_start", (event) => {
    if (section) event.systemPromptOptions.sections[SectionName] = section;
  });

  pi.registerCommand(FlagName, {
    description: "Show or set the project whose memory is loaded (`none` clears it)",
    handler: async (args, ctx) => {
      const requested = args.trim();
      if (requested === "") {
        ctx.ui.notify(`project: ${project ?? "none"}`, "info");
        return;
      }
      if (requested !== "none" && !ProjectName.test(requested)) {
        ctx.ui.notify(`Invalid project name "${requested}"`, "error");
        return;
      }
      project = requested === "none" ? undefined : requested;
      pi.appendEntry(EntryType, { name: project ?? null });
      rebuild(ctx);
      ctx.ui.notify(`project: ${project ?? "none"} (applies from the next prompt)`, "info");
    },
  });

  pi.registerCommand("memory", {
    description: "Show which memory is loaded",
    handler: async (_args, ctx) => {
      const memoryRoot = path.join(getAgentDir(), "memory");
      const lines = [
        `layers: ${listDirs(memoryRoot).join(", ") || "none"} (${memoryRoot})`,
        `project: ${project ?? "none"}`,
        `path scope: ${pathMemoryDir(ctx.cwd)}`,
        `prompt section: ${Buffer.byteLength(section)} bytes`,
      ];
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
