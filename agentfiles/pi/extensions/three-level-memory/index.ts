// Memory extension for pi: notes from earlier sessions, put into the system prompt as the
// `user_memory` section, plus the full text of the skills config.json auto-loads. Every refresh
// replaces the copy the model sees instead of appending another one.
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
// `/project-pin` stores names per working directory, in Pi's session directory; new sessions
// there start with them.
//
// Index format (MEMORY.md): lines above the first heading are ignored (they hold another
// agent's scope rules), then `# Heading` sections of `- [Title](relative/path.md) hook` lines.
// Entries under a heading that reads exactly "ALWAYS READ" (any case) are inlined in full; the
// rest are listed with their path and read on demand.

import * as fs from "node:fs";
import * as path from "node:path";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import {
  type InlineNote, memoryLines, type MemoryReport, MemorySlot,
} from "../../shared/memory-report.ts";
import { SkillUsage } from "../../shared/skill-usage.ts";
import { expandHome } from "../../shared/paths.ts";
import { type AutoSkill, branchUses, readAutoSkills, readSkill, skillRequest } from "./skills.ts";
import {
  EmptyIndex, EntryLine, HeadingLine, IndexName, localRoot, pathName, ProjectName,
} from "./storage.ts";

interface Budget {
  remaining: number;
  notes: InlineNote[];
}

const SectionName = "user_memory";
const FlagName = "project";
const EntryType = "memory-project";
// In Pi's session directory: per working directory, the projects new sessions there start with.
const PinsName = "pinned-projects.json";
// Bytes of ALWAYS READ files inlined per session. Entries past it stay listed with their path.
const InlineBudgetBytes = 48 * 1024;
// Largest MEMORY.md read. An index this big is a mistake, not memory.
const MaxIndexBytes = 256 * 1024;
// Closing tags of the blocks a note is inlined in. A note holding one would end its block early.
const ClosingTag = /<\/\s*(?:memory_file|user_memory)\b/i;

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

function realPath(target: string): string | undefined {
  try {
    return fs.realpathSync(target);
  } catch {
    return undefined;
  }
}

// Where a memory root's files may come from: the root's real path, plus the real folder of its
// MEMORY.md when MEMORY.md and memory/ are linked there as a pair (an installer may link both
// into one tracked folder). A memory/ linked anywhere else adds nothing, so its notes are skipped.
function rootBases(rootDir: string): string[] {
  const root = realPath(rootDir);
  if (!root) return [];
  const index = realPath(path.join(rootDir, IndexName));
  const notes = realPath(path.join(rootDir, "memory"));
  const paired = index && notes && notes === path.join(path.dirname(index), "memory");
  return paired ? [root, path.dirname(index)] : [root];
}

interface MemoryFile {
  real: string;
  size: number;
}

// The file when its real path is a regular file inside one of `bases`; otherwise why not. The
// loader reads with fs, outside the permission engine, so an index entry or a link must not
// reach a key or a device through it.
function confined(file: string, bases: readonly string[]): MemoryFile | string {
  const real = realPath(file);
  if (!real) return "missing";
  if (!bases.some((base) => real.startsWith(base + path.sep))) return "outside its memory root";
  const info = fs.statSync(real, { throwIfNoEntry: false });
  if (!info?.isFile()) return "not a regular file";
  return { real, size: info.size };
}

// Never read a file that cannot fit the remaining budget.
// The note's text, or why it is not inlined.
function readWithin(file: MemoryFile, budget: Budget): string | { reason: string } {
  const overBudget = { reason: "over the inline budget" };
  if (file.size > budget.remaining) return overBudget;
  let text: string;
  try {
    text = fs.readFileSync(file.real, "utf-8");
  } catch (error) {
    return { reason: `cannot read (${(error as NodeJS.ErrnoException).code})` };
  }
  const size = Buffer.byteLength(text);
  if (size > budget.remaining) return overBudget;
  if (ClosingTag.test(text)) return { reason: "holds a closing memory tag" };
  budget.remaining -= size;
  return text.trim();
}

// One memory directory rendered for the prompt: its index with absolute paths, then the full
// text of its ALWAYS READ files. Keep the load status even when there is no text to inject.
function renderIndex(rootDir: string, budget: Budget): { text?: string; status: string } {
  const bases = rootBases(rootDir);
  const index = confined(path.join(rootDir, IndexName), bases);
  if (typeof index === "string") {
    if (index !== "missing") return { status: `${IndexName} ${index}; not loaded` };
    return { status: isDirectory(rootDir) ? `missing ${IndexName}` : "missing directory" };
  }
  if (index.size > MaxIndexBytes) {
    return { status: `${IndexName} over ${MaxIndexBytes} bytes; not loaded` };
  }
  let indexText: string;
  try {
    indexText = fs.readFileSync(index.real, "utf-8");
  } catch (error) {
    return { status: `cannot read ${IndexName} (${(error as NodeJS.ErrnoException).code})` };
  }

  const listed: string[] = [];
  const inlined: string[] = [];
  let seenHeading = false;
  let alwaysRead = false;
  let entryCount = 0;
  let skipped = 0;
  let notInlined = 0;

  for (const line of indexText.split("\n")) {
    // A closing memory tag in the index itself would end the prompt section early: such a line
    // is replaced by a marker, and a heading holding one inlines nothing below it.
    const tagged = ClosingTag.test(line);
    const heading = HeadingLine.exec(line);
    if (heading) {
      seenHeading = true;
      // Exact, so a heading such as "Not always read" does not inline its entries.
      alwaysRead = !tagged && heading[1].trim().toLowerCase() === "always read";
      listed.push(tagged ? "# [heading not loaded: holds a closing memory tag]" : line);
      if (tagged) skipped += 1;
      continue;
    }
    if (!seenHeading) continue;
    if (tagged) {
      listed.push("[line not loaded: holds a closing memory tag]");
      skipped += 1;
      continue;
    }

    const entry = EntryLine.exec(line);
    if (!entry) {
      listed.push(line);
      continue;
    }
    const [, title, target, hook] = entry;
    const filePath = path.resolve(rootDir, target);
    entryCount += 1;
    const file = confined(filePath, bases);
    if (typeof file === "string" && file !== "missing") {
      // Listed so the reason is visible, never read.
      listed.push(`- ${title} (${filePath}) [not loaded: ${file}]`);
      skipped += 1;
      continue;
    }
    let note = hook;
    if (alwaysRead) {
      const body = typeof file === "string" ? { reason: file } : readWithin(file, budget);
      if (typeof body === "string") {
        inlined.push(`<memory_file path="${filePath}">\n${body}\n</memory_file>`);
        // Count the actual prompt text, not the file on disk or the enclosing tags.
        budget.notes.push({ title, bytes: Buffer.byteLength(body) });
      } else {
        // Still ALWAYS READ: the marker tells the model to read the file itself.
        note = `${hook} [not inlined: ${body.reason}; read the file]`.trim();
        notInlined += 1;
      }
    }
    listed.push(`- ${title} (${filePath}) ${note}`.trimEnd());
  }

  if (entryCount === 0) return { status: "no indexed entries" };
  return {
    text: [listed.join("\n").trim(), ...inlined].join("\n\n"),
    status: `${entryCount} indexed, ${inlined.length} inlined` +
      (notInlined ? `, ${notInlined} not inlined` : "") +
      (skipped ? `, ${skipped} skipped` : ""),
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
    "- Save notes and index entries with the ordinary write and edit tools. The permission engine",
    "  reviews each file like any other change. Memory reloads after a successful write or edit.",
    "- Before any GLOBAL or ALWAYS READ change, stop and ask the user in chat, every time.",
    "  Ask explicitly before deleting any memory. Never get around a refusal with other tools.",
    "- After saving, report the scope and the note and index paths you changed. If a write fails,",
    "  report the error and any partial save. Never silently retry at another scope.",
    `- GLOBAL root: ${path.join(getAgentDir(), "memory")}/<layer>/ (named in its heading below).`,
    "- Use the requested scope. Never substitute PATH if PROJECT is missing, denied or unclear.",
    "  For PROJECT use the named project or the sole active one. Otherwise ask which project;",
    "  read precedence does not choose the write target. A project selection is not consent.",
    `- PROJECT root: ${projectRoot}/<name>/ (one project, not the list).`,
    `- PATH root: ${pathDir}/. Only default to PATH and offer promotion if no scope was given.`,
    `- Under the chosen root, save one fact in memory/<kebab-name>.md and index it in ${IndexName}.`,
    "  For an update, read the old note first and keep its file name and index entry.",
    `- ${IndexName} needs a heading first ("# ALWAYS READ" or "# Context-dependent"); lines above`,
    "  the first heading are ignored. Entry line: `- [Title](memory/<file>.md) one-line hook`.",
    "  Never move an entry into ALWAYS READ unless the user asked for that.",
    "- File: frontmatter with name, description and metadata.type (user | feedback | project |",
    "  reference), then the fact. For feedback and project add **Why:** and **How to apply:**.",
    "- Save only what changes behaviour in a later session and holds across sessions. Not task",
    "  status, not what the repo already records. Update instead of duplicating; when a memory",
    "  turns out wrong, say so and correct it the same way.",
  ].join("\n");
}

function buildSection(cwd: string, projects: string[]): {
  section: string;
  loadDetails: string[];
  notes: InlineNote[];
} {
  const memoryRoot = path.join(getAgentDir(), "memory");
  const layers = listDirs(memoryRoot);
  const pathDir = pathMemoryDir(cwd);
  const budget: Budget = { remaining: InlineBudgetBytes, notes: [] };
  const projectRoot = projectMemoryRoot();
  const parts: string[] = [rulesText(projectRoot, pathDir, projects)];

  // One load status per scope, for /refresh-memory and /memory; only projects show it in the prompt.
  const loadDetails: string[] = [];
  for (const layer of layers) {
    const dir = path.join(memoryRoot, layer);
    const { text, status } = renderIndex(dir, budget);
    loadDetails.push(`GLOBAL ${dir}: ${status}`);
    if (text) parts.push(`## GLOBAL, layer ${layer}\n${text}`);
  }
  for (const project of projects) {
    const dir = path.join(projectRoot, project);
    const { text, status } = renderIndex(dir, budget);
    const missing = isDirectory(path.join(dir, "memory")) ? "" : "; missing memory/";
    const detail = `${dir}: ${status}${missing}`;
    loadDetails.push(`PROJECT ${detail}`);
    parts.push(`## PROJECT ${project}\n${detail}${text ? `\n${text}` : ""}`);
  }
  const { text, status } = renderIndex(pathDir, budget);
  loadDetails.push(`PATH ${pathDir}: ${status}`);
  if (text) parts.push(`## PATH ${cwd}\n${text}`);

  const available = listDirs(projectRoot);
  if (available.length > 0) parts.push(`Project directories: ${available.join(", ")}.`);
  return { section: parts.join("\n\n"), loadDetails, notes: budget.notes };
}

// `none` clears the entire list. Reject an invalid list rather than applying part of it.
function parseProjects(text: string): string[] | undefined {
  const names = text.trim().split(/\s+/);
  if (names.length === 1 && names[0] === "none") return [];
  if (names.some((name) => name === "none" || !ProjectName.test(name))) return undefined;
  return new Set(names).size === names.length ? names : undefined;
}

// Pi's session directory: one per working directory by default, but a custom `sessionDir` is a
// single folder for all of them, so the file maps each directory to its names. An unsaved
// session has none.
function pinsFile(ctx: ExtensionContext): string | undefined {
  const dir = ctx.sessionManager.getSessionDir();
  return dir ? path.join(dir, PinsName) : undefined;
}

// A missing file holds no pins. Unreadable or malformed throws, so a write never drops the
// pins of other directories.
function readPinMap(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const map = JSON.parse(text) as unknown;
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    throw new Error(`${file}: expected an object of directory to project names`);
  }
  return map as Record<string, unknown>;
}

function readPins(ctx: ExtensionContext): string[] {
  const file = pinsFile(ctx);
  if (!file) return [];
  try {
    const names = readPinMap(file)[ctx.cwd];
    if (!Array.isArray(names)) return [];
    return [...new Set(names.filter((name): name is string =>
      typeof name === "string" && ProjectName.test(name)))];
  } catch (error) {
    if (ctx.hasUI) ctx.ui.notify(`memory: ignoring pins: ${String(error)}`, "warning");
    return [];
  }
}

function writePins(ctx: ExtensionContext, names: string[]): void {
  const file = pinsFile(ctx);
  if (!file) throw new Error("this session is not saved, so it has no session directory");
  const map = readPinMap(file);
  if (names.length) map[ctx.cwd] = names;
  else delete map[ctx.cwd];
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
}

// Complete the last word with a project directory name not already typed.
function completeProjects(prefix: string): AutocompleteItem[] | null {
  const words = prefix.trimStart().split(/\s+/);
  const partial = words.pop() ?? "";
  const lead = words.length ? `${words.join(" ")} ` : "";
  const items = listDirs(projectMemoryRoot())
    .filter((name) => name.startsWith(partial) && !words.includes(name))
    .map((name) => ({ value: `${lead}${name}`, label: name }));
  return items.length ? items : null;
}

// Real directories the loaded memory is read from: each root, plus wherever its index and notes
// directory link to. A write under any of them changes what the next request should carry.
function loadedMemoryDirs(cwd: string, projects: string[]): string[] {
  const memoryRoot = path.join(getAgentDir(), "memory");
  const roots = [
    ...listDirs(memoryRoot).map((layer) => path.join(memoryRoot, layer)),
    ...projects.map((name) => path.join(projectMemoryRoot(), name)),
    pathMemoryDir(cwd),
  ];
  const dirs = new Set<string>();
  for (const root of roots) {
    for (const target of [root, path.join(root, "memory"), path.join(root, IndexName)]) {
      try {
        const real = fs.realpathSync(target);
        dirs.add(target.endsWith(IndexName) ? path.dirname(real) : real);
      } catch {
        // Not created yet: nothing there is loaded.
      }
    }
  }
  return [...dirs];
}

function isLoadedMemory(file: string, cwd: string, projects: string[]): boolean {
  let real: string;
  try {
    real = fs.realpathSync(file);
  } catch {
    return false;
  }
  return loadedMemoryDirs(cwd, projects).some((dir) =>
    real === dir || real.startsWith(dir + path.sep));
}

// The `--project` flag wins, then the last selection saved in this session, then the pins of
// this working directory (a new session).
function startProjects(pi: ExtensionAPI, ctx: ExtensionContext, pins: string[]): string[] {
  const flagged = pi.getFlag(FlagName);
  if (typeof flagged === "string") {
    const selected = parseProjects(flagged);
    if (selected) return selected;
    if (ctx.hasUI) ctx.ui.notify(`Invalid --project list: ${flagged}`, "error");
    return [];
  }

  let saved: string[] | undefined;
  for (const entry of ctx.sessionManager.getEntries()) {
    if (entry.type === "custom" && entry.customType === EntryType) {
      const name = (entry.data as { name?: unknown } | undefined)?.name;
      saved = typeof name === "string" ? parseProjects(name) ?? [] : [];
    }
  }
  return saved ?? pins;
}

interface LoadedSkill {
  config: AutoSkill;
  text: string;
  enabled: boolean;
}

/**
 * Registers the `--project` flag, the `/project*` commands, `/refresh-memory`, `/memory`, and the
 * `user_memory` and auto-loaded skill prompt sections.
 */
export default function memory(pi: ExtensionAPI): void {
  let projects: string[] = [];
  let pins: string[] = [];
  let section = "";
  let loadDetails: string[] = [];
  let notes: InlineNote[] = [];
  let refreshedAt: number | undefined;
  let skills: LoadedSkill[] = [];
  let used = new SkillUsage();
  let known = new Set<string>();
  const replaySkills = (ctx: ExtensionContext) => {
    used = new SkillUsage();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "message") used.observe(entry.message);
    }
  };

  // Montifier's startup report, /info and side panel share what loaded here. Extensions load
  // separately, so publish the reader through a process-wide slot, not a module variable.
  const slots = globalThis as Record<symbol, unknown>;
  const report = (): MemoryReport => {
    const loaded = new Set([...used.names].filter((name) => known.has(name)));
    for (const skill of skills) {
      if (skill.text && skill.enabled) loaded.add(skill.config.name);
    }
    return { loadDetails, projects, pins, notes, refreshedAt, skills: [...loaded].sort() };
  };
  // The file each write or edit call in flight targets, by tool call.
  const pendingWrites = new Map<string, string>();
  const promptSections = (): Record<string, string> => {
    const sections: Record<string, string> = { [SectionName]: section };
    for (const { config, text, enabled } of skills) {
      // Keep an empty entry so context_with_system removes the previous model's section.
      sections[`${config.name}_skill`] = text && !enabled ?
        `The ${config.name} skill is off at the user's request.` : text;
    }
    return sections;
  };

  // Keep prompt text stable between session start, project changes, memory writes and compactions.
  const rebuild = (ctx: ExtensionContext): void => {
    try {
      ({ section, loadDetails, notes } = buildSection(ctx.cwd, projects));
      refreshedAt = Date.now();
    } catch (error) {
      // Memory must not take the session down. Load nothing and say so, never half of it.
      section = "";
      loadDetails = ["memory failed to load"];
      notes = [];
      refreshedAt = undefined;
      if (ctx.hasUI) ctx.ui.notify(`memory: failed to load (${String(error)})`, "error");
    }
    if (ctx.hasUI) {
      // Keep the status for other footers. Montifier's panel uses the structured pins above.
      const labels = projects.map((name) => pins.includes(name) ? `*${name}*` : name);
      ctx.ui.setStatus("memory", projects.length ? `mem: ${labels.join(", ")}` : undefined);
    }
  };

  pi.registerFlag(FlagName, {
    description: 'Project names in order, last wins (e.g. --project "dotfiles tooling")',
    type: "string",
  });

  // Re-read every loaded memory and auto-loaded skill.
  const refresh = (ctx: ExtensionContext): void => {
    rebuild(ctx);
    skills = readAutoSkills(ctx).map((config) => ({
      config, text: readSkill(ctx, config), enabled: branchUses(config, ctx),
    }));
  };

  const select = (ctx: ExtensionContext, selected: string[]): void => {
    projects = selected;
    // The existing session entry stores text; a single saved name is already a valid list.
    pi.appendEntry(EntryType, { name: projects.join(" ") || null });
    rebuild(ctx);
  };

  const announce = (ctx: ExtensionContext, what: string): void => {
    const notice = `${what}. Active: ${projects.join(" ") || "none"} (applies from the next request)`;
    // The same lines as Montifier's startup report.
    ctx.ui.notify([notice, ...memoryLines(ctx.ui.theme, loadDetails)].join("\n"), "info");
  };

  // Distinct project names, never `none`, or an error and nothing.
  const requestedNames = (args: string, ctx: ExtensionContext): string[] | undefined => {
    const parsed = parseProjects(args);
    if (parsed?.length) return parsed;
    ctx.ui.notify("Name one or more distinct projects, separated by spaces.", "error");
    return undefined;
  };

  const savePins = (ctx: ExtensionContext, next: string[]): boolean => {
    try {
      writePins(ctx, next);
    } catch (error) {
      ctx.ui.notify(`Could not save pins: ${String(error)}`, "error");
      return false;
    }
    pins = next;
    return true;
  };

  pi.on("session_shutdown", () => {
    pendingWrites.clear();
    if (slots[MemorySlot] === report) delete slots[MemorySlot];
  });
  pi.on("session_start", async (event, ctx) => {
    pendingWrites.clear();
    known = new Set(pi.getCommands().filter((command) => command.source === "skill")
      .map((command) => command.name.replace(/^skill:/, "")));
    replaySkills(ctx);
    if (ctx.mode === "tui") slots[MemorySlot] = report;
    pins = readPins(ctx);
    projects = startProjects(pi, ctx, pins);
    if (event.reason === "startup" && typeof pi.getFlag(FlagName) === "string") {
      await offerProjectSetup(projects, ctx);
    }
    refresh(ctx);
  });
  pi.on("model_select", ({ model }, ctx) => {
    for (const skill of skills) {
      if (skill.config.modelContains) skill.text = readSkill(ctx, skill.config, model);
    }
  });
  pi.on("message_end", ({ message }) => used.observe(message));
  pi.on("session_tree", (_event, ctx) => {
    replaySkills(ctx);
    for (const skill of skills) skill.enabled = branchUses(skill.config, ctx);
  });
  pi.on("session_compact", (_event, ctx) => refresh(ctx));

  // Reload after a successful write or edit of a loaded memory file. Other edits: /refresh-memory.
  pi.on("tool_execution_start", ({ toolCallId, toolName, args }, ctx) => {
    const file = (args as { path?: unknown } | undefined)?.path;
    if ((toolName === "write" || toolName === "edit") && typeof file === "string") {
      pendingWrites.set(toolCallId, path.resolve(ctx.cwd, expandHome(file)));
    }
  });
  pi.on("tool_execution_end", ({ toolCallId, isError }, ctx) => {
    const file = pendingWrites.get(toolCallId);
    pendingWrites.delete(toolCallId);
    if (file && !isError && isLoadedMemory(file, ctx.cwd, projects)) rebuild(ctx);
  });

  // Pi records each change as a patch after the leading system message. Send the model one
  // current copy instead: the leading message carries our sections, later patches lose them.
  // This also covers the several requests an automatic continuation makes after compaction.
  pi.on("context_with_system", ({ messages }) => {
    const head = messages[0];
    if (head?.role !== "system" || !head.sections) return undefined;
    const current = Object.entries(promptSections());
    let changed = false;
    const updated: typeof messages = [];
    for (const [index, msg] of messages.entries()) {
      if (msg.role !== "system" || !msg.sections) {
        updated.push(msg);
        continue;
      }
      const sections = { ...msg.sections };
      let touched = false;
      for (const [name, body] of current) {
        const wanted = index === 0 && body ? `<${name}>\n${body}\n</${name}>` : undefined;
        if (wanted === undefined ? !Object.hasOwn(sections, name) : sections[name] === wanted) continue;
        if (wanted === undefined) delete sections[name];
        else sections[name] = wanted;
        touched = true;
      }
      changed ||= touched;
      // A patch left with nothing to apply carried only our sections.
      if (index > 0 && Object.keys(sections).length === 0 && !msg.toolsAdded?.length &&
          !msg.toolsRemoved?.length && !msg.content) {
        changed = true;
        continue;
      }
      updated.push(touched ? { ...msg, sections } : msg);
    }
    return changed ? { messages: updated } : undefined;
  });

  pi.on("before_agent_start", (event) => {
    if (event.messageType === "user") {
      for (const skill of skills) {
        skill.enabled = skillRequest(skill.config, event.prompt) ?? skill.enabled;
      }
    }
    Object.assign(event.systemPromptOptions.sections, promptSections());
  });

  pi.registerCommand(FlagName, {
    description: "Show or replace the active project list (last wins; `none` clears it)",
    getArgumentCompletions: completeProjects,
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
      select(ctx, selected);
      announce(ctx, "Selected");
    },
  });

  pi.registerCommand(`${FlagName}-add`, {
    description: "Append projects to the active list (later projects win)",
    getArgumentCompletions: completeProjects,
    handler: async (args, ctx) => {
      const requested = requestedNames(args, ctx);
      if (!requested) return;
      const added = requested.filter((name) => !projects.includes(name));
      await offerProjectSetup(added, ctx);
      select(ctx, [...projects, ...added]);
      announce(ctx, `Added: ${added.join(" ") || "none (already active)"}`);
    },
  });

  pi.registerCommand(`${FlagName}-drop`, {
    description: "Remove projects from the active list of this session",
    getArgumentCompletions: completeProjects,
    handler: async (args, ctx) => {
      const requested = requestedNames(args, ctx);
      if (!requested) return;
      const inactive = requested.filter((name) => !projects.includes(name));
      if (inactive.length) {
        ctx.ui.notify(`Not active: ${inactive.join(" ")}. Nothing dropped.`, "error");
        return;
      }
      select(ctx, projects.filter((name) => !requested.includes(name)));
      announce(ctx, `Dropped: ${requested.join(" ")}`);
    },
  });

  pi.registerCommand(`${FlagName}-pin`, {
    description: "Pin projects to this directory: new sessions here load them. No names: list pins",
    getArgumentCompletions: completeProjects,
    handler: async (args, ctx) => {
      if (args.trim() === "") {
        const where = pinsFile(ctx) ?? "unsaved session: no pins";
        ctx.ui.notify(`pinned here: ${pins.join(" ") || "none"} (${where})`, "info");
        return;
      }
      const requested = requestedNames(args, ctx);
      if (!requested) return;
      await offerProjectSetup(requested, ctx);
      if (!savePins(ctx, [...pins, ...requested.filter((name) => !pins.includes(name))])) return;
      select(ctx, [...projects, ...requested.filter((name) => !projects.includes(name))]);
      announce(ctx, `Pinned here: ${pins.join(" ")}`);
    },
  });

  pi.registerCommand(`${FlagName}-unpin`, {
    description: "Unpin projects from this directory. Running sessions keep them loaded",
    getArgumentCompletions: completeProjects,
    handler: async (args, ctx) => {
      const requested = requestedNames(args, ctx);
      if (!requested) return;
      const unpinned = requested.filter((name) => !pins.includes(name));
      if (unpinned.length) {
        ctx.ui.notify(`Not pinned here: ${unpinned.join(" ")}. Nothing unpinned.`, "error");
        return;
      }
      if (!savePins(ctx, pins.filter((name) => !requested.includes(name)))) return;
      rebuild(ctx);
      announce(ctx, `Unpinned: ${requested.join(" ")}; still loaded in this session`);
    },
  });

  pi.registerCommand("refresh-memory", {
    description: "Re-read all loaded memory and auto-loaded skills, replacing what the model sees",
    handler: async (_args, ctx) => {
      pins = readPins(ctx);
      refresh(ctx);
      announce(ctx, `Memory reloaded: ${Buffer.byteLength(section)} bytes`);
    },
  });

  pi.registerCommand("memory", {
    description: "Show which memory is loaded",
    handler: async (_args, ctx) => {
      const memoryRoot = path.join(getAgentDir(), "memory");
      const lines = [
        `global layers: ${listDirs(memoryRoot).join(", ") || "none"} (${memoryRoot})`,
        `projects at last refresh (last wins): ${projects.join(", ") || "none"}`,
        ...loadDetails,
        `pinned here: ${pins.join(", ") || "none"}`,
        `path scope: ${pathMemoryDir(ctx.cwd)}`,
        `prompt section: ${Buffer.byteLength(section)} bytes`,
        `auto-loaded skills: ${skills.filter((skill) => skill.text).map(({ config, enabled }) =>
          `${config.name}${enabled ? "" : " (off)"}`).join(", ") || "none"}`,
      ];
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
