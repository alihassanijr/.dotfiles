// A memory is saved only when both the note and its index entry have been read back.
// Let Pi perform the file operations so its normal permissions still apply.
import * as fs from "node:fs";
import * as path from "node:path";

export const IndexName = "MEMORY.md";
export const EmptyIndex = "# ALWAYS READ\n\n# Context-dependent\n";
export const HeadingLine = /^#+\s+(.*)$/;
export const EntryLine = /^\s*-\s*\[([^\]]+)\]\(([^)]+)\)\s*(.*)$/;

export interface MemoryRequest {
  scope: "PROJECT" | "PATH" | "GLOBAL";
  project?: string;
  layer?: string;
  slug: string;
  title: string;
  description: string;
  kind: "feedback" | "project" | "reference" | "user";
  body: string;
  alwaysRead?: boolean;
  replace?: boolean;
}

interface MemoryAccess {
  pathDir: string;
  projectRoot: string;
  projects: readonly string[];
  globalRoot: string;
  layers: readonly string[];
  confirm: (title: string, message: string) => Promise<boolean>;
  invoke: (tool: "read" | "edit" | "write", args: Record<string, unknown>) => Promise<string>;
}

function targetDir(request: MemoryRequest, access: MemoryAccess): string {
  const { scope, layer, project } = request;
  if (scope !== "PROJECT" && project !== undefined) throw new Error("project requires PROJECT");
  if (scope !== "GLOBAL" && layer !== undefined) throw new Error("layer requires GLOBAL");
  if (scope === "PATH") return access.pathDir;
  if (scope === "PROJECT") {
    const name = project ?? (access.projects.length === 1 ? access.projects[0] : undefined);
    if (!name || !access.projects.includes(name)) {
      throw new Error("Name one active project. Use /project to select it first. No PATH fallback.");
    }
    return path.join(access.projectRoot, name);
  }
  if (scope === "GLOBAL" && layer && access.layers.includes(layer)) {
    return path.join(access.globalRoot, layer);
  }
  throw new Error("GLOBAL requires an existing layer name.");
}

function formatNote(request: MemoryRequest): string {
  const { slug, title, description, kind, body } = request;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Use a kebab-case slug.");
  if (!title.trim() || /[\[\]\r\n]/.test(title) || !description.trim() ||
      /[\r\n]/.test(description)) {
    throw new Error("Supply a one-line title without brackets and a one-line description.");
  }
  if (!body.trim()) throw new Error("Memory body is empty.");
  return ["---", `name: ${slug}`, `description: ${JSON.stringify(description.trim())}`,
    "metadata:", `  type: ${kind}`, "---", "", body.trim(), ""].join("\n");
}

// Match the loader's heading and link syntax. Never silently move a rule into ALWAYS READ.
function indexEntry(index: string, request: MemoryRequest, dir: string) {
  const target = `memory/${request.slug}.md`;
  const line = `- [${request.title.trim()}](${target}) ${request.description.trim()}`;
  const lines = index.split(/\r?\n/);
  let heading = "";
  let previous: string | undefined;
  let always = false;
  for (const current of lines) {
    const header = HeadingLine.exec(current);
    if (header) heading = header[1];
    const entry = EntryLine.exec(current);
    if (!entry || path.resolve(dir, entry[2]) !== path.join(dir, target)) continue;
    if (!heading || previous !== undefined) throw new Error(`Ambiguous index entry: ${target}`);
    previous = current;
    always = /always read/i.test(heading);
  }
  if (previous !== undefined) {
    if (request.alwaysRead !== undefined && request.alwaysRead !== always) {
      throw new Error(`Changing the section of ${target} requires a separate index edit.`);
    }
    return { oldText: previous, newText: line, always };
  }
  always = request.alwaysRead ?? false;
  const section = always ? "# ALWAYS READ" : "# Context-dependent";
  const header = lines.find((item) => item.trimEnd() === section);
  if (header) return { oldText: header, newText: `${header}\n${line}`, always };
  // Older indexes may have only one section. Append the missing heading, not a stray entry.
  const last = lines.findLast((item) => item.trim() !== "") ?? "";
  return { oldText: last, newText: `${last}\n\n${section}\n${line}`, always };
}

async function readFile(access: MemoryAccess, file: string): Promise<string | undefined> {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return undefined;
  if (!info.isFile()) throw new Error(`Not a regular file: ${file}`);
  const text = await access.invoke("read", { path: file });
  if (Buffer.byteLength(text) !== info.size) throw new Error(`Incomplete or changed read: ${file}`);
  return text;
}

export async function saveMemory(request: MemoryRequest, access: MemoryAccess) {
  const noteText = formatNote(request);
  const dir = targetDir(request, access);
  const notes = path.join(dir, "memory");
  const note = path.join(notes, `${request.slug}.md`);
  const localIndex = path.join(dir, IndexName);
  // GLOBAL layers intentionally link both MEMORY.md and memory/ into their dotfiles repo.
  const global = request.scope === "GLOBAL";
  if (!global && fs.lstatSync(notes, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`Link the whole memory root, not its memory/ subdirectory: ${notes}`);
  }
  const index = global && fs.existsSync(localIndex) ? fs.realpathSync(localIndex) : localIndex;
  const destination = `${request.scope}: ${note}\nIndex: ${index}`;
  const original = await readFile(access, note);
  const existing = await readFile(access, index);
  const before = existing || EmptyIndex;
  const entry = indexEntry(before, request, dir);
  const changed = original !== undefined && original !== noteText;
  if (changed && !request.replace) throw new Error(`Read ${note} before requesting replace: true.`);
  if (entry.oldText !== entry.newText && before.indexOf(entry.oldText) !==
      before.lastIndexOf(entry.oldText)) {
    throw new Error(`Ambiguous edit in ${index}. No files written.`);
  }
  const after = before.replace(entry.oldText, () => entry.newText);
  if (existing === after && original === noteText) return destination;
  // Pi's read tool truncates at 50 KiB or 2000 lines. Reject unverifiable changes up front.
  for (const text of [noteText, after]) {
    if (Buffer.byteLength(text) > 50 * 1024 || text.split("\n").length > 2000) {
      throw new Error(`Memory exceeds read-back limits. No files written.\n${destination}`);
    }
  }

  if (request.scope !== "PATH") {
    const action = changed ? "Replace" : "Save";
    const section = entry.always ? "ALWAYS READ" : "Context-dependent";
    const preview = `${destination}\n${section}: ${request.title}\n\n${noteText}`;
    if (!await access.confirm(`${action} ${request.scope} memory?`, preview)) {
      throw new Error(`Memory change not approved. No files written.\n${destination}`);
    }
  }

  async function apply(file: string, prior: string | undefined, next: string, edit?: {
    oldText: string; newText: string;
  }): Promise<void> {
    if (prior === next) return;
    if (!prior) {
      if (await readFile(access, file) !== prior) throw new Error(`File changed: ${file}`);
      await access.invoke("write", { path: file, content: next });
    } else {
      const change = edit ?? { oldText: prior, newText: next };
      await access.invoke("edit", { path: file, edits: [change] });
    }
  }

  let noteVerified = false;
  try {
    await apply(note, original, noteText);
    if (await readFile(access, note) !== noteText) throw new Error("Note verification failed.");
    noteVerified = true;
    await apply(index, existing, after, { oldText: entry.oldText, newText: entry.newText });
    const saved = await readFile(access, index);
    const match = saved && indexEntry(saved, request, dir);
    if (!match || match.oldText !== match.newText || match.always !== entry.always) {
      throw new Error("Index verification failed.");
    }
    if (await readFile(access, note) !== noteText) throw new Error("Note changed during save.");
    return destination;
  } catch (error) {
    const state = noteVerified ? "Note verified before index step" : "Note not verified";
    throw new Error(`Incomplete save: ${state}. ${String(error)}\n${destination}`);
  }
}
