// A memory is saved only when both the note and its index entry have been read back.
// Bundle the note and index into one review, with policy checks on both sides of the wait.
import * as path from "node:path";
import type { Decision, MemoryApprovals, Policy, Preview, Scope } from "./approval.ts";
import { commit, inspect, pathName } from "./storage.ts";

export const EmptyIndex = "# ALWAYS READ\n\n# Context-dependent\n";
export const HeadingLine = /^#+\s+(.*)$/;
export const EntryLine = /^\s*-\s*\[([^\]]+)\]\(([^)]+)\)\s*(.*)$/;

export interface MemoryRequest {
  scope: Scope;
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
  cwd: string;
  agentDir: string;
  projects: readonly string[];
  layers: readonly string[];
  approvals: MemoryApprovals;
  policy: () => Policy;
  confirm: (preview: Preview) => Promise<Decision>;
  queue: (file: string, action: () => Promise<void>) => Promise<void>;
}

function targetName(request: MemoryRequest, access: MemoryAccess): string {
  const { scope, layer, project } = request;
  if (scope !== "PROJECT" && project !== undefined) throw new Error("project requires PROJECT");
  if (scope !== "GLOBAL" && layer !== undefined) throw new Error("layer requires GLOBAL");
  if (scope === "PATH") return pathName(access.cwd);
  if (scope === "PROJECT") {
    const name = project ?? (access.projects.length === 1 ? access.projects[0] : undefined);
    if (!name || !access.projects.includes(name)) {
      throw new Error("Name one active project. Use /project to select it first. No PATH fallback.");
    }
    return name;
  }
  if (scope === "GLOBAL" && layer && access.layers.includes(layer)) {
    return layer;
  }
  throw new Error("GLOBAL requires an existing layer name.");
}

function formatNote(request: MemoryRequest): string {
  const { slug, title, description, kind, body } = request;
  // Never let control sequences in a proposed memory spoof the confirmation UI.
  if (/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(
    title + description + body) || /\r(?!\n)/.test(body)) {
    throw new Error("Memory contains unsafe display controls.");
  }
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
    if (!entry) continue;
    const linked = path.resolve(dir, entry[2]);
    const wanted = path.join(dir, target);
    if (linked.toLowerCase() !== wanted.toLowerCase()) continue;
    if (linked !== wanted) throw new Error(`Conflicting index spelling: ${target}`);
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

export async function saveMemory(request: MemoryRequest, access: MemoryAccess) {
  const { scope, slug } = request;
  const { agentDir, cwd, approvals } = access;
  const name = targetName(request, access);
  const target = { agentDir, cwd, scope, name, slug };
  const noteText = formatNote(request);
  const policy = access.policy();
  const mode = policy.mode;
  const prior = inspect(target, policy);
  const { note, index, original, existing, root } = prior;
  const destination = `${scope}: ${note}\nIndex: ${index}`;
  const before = existing || EmptyIndex;
  const entry = indexEntry(before, request, prior.alias);
  const changed = original !== undefined && original !== noteText;
  if (changed && !request.replace) throw new Error(`Read ${note} before requesting replace: true.`);
  if (entry.oldText !== entry.newText && before.indexOf(entry.oldText) !==
      before.lastIndexOf(entry.oldText)) {
    throw new Error(`Ambiguous edit in ${index}. No files written.`);
  }
  const after = before.replace(entry.oldText, () => entry.newText);
  const checked = indexEntry(after, request, prior.alias);
  if (checked.oldText !== checked.newText || checked.always !== entry.always) {
    throw new Error("Invalid memory index edit. No files written.");
  }
  if (existing === after && original === noteText) return destination;
  // Keep both files readable by Pi's read tool (50 KiB or 2000 lines).
  for (const text of [noteText, after]) {
    if (Buffer.byteLength(text) > 50 * 1024 || text.split("\n").length > 2000) {
      throw new Error(`Memory exceeds read-back limits. No files written.\n${destination}`);
    }
  }

  // The flattened PATH directory name is not unique: include the unmodified cwd in the grant.
  const grantKey = scope === "PATH" ? `${root}\0${cwd}` : root;
  const required = approvals.requirement(scope, grantKey, entry.always, mode, prior.protectedAsk);
  let remember = false;
  if (required !== "automatic") {
    const section = entry.always ? "ALWAYS READ" : "Context-dependent";
    const decision = await access.confirm({
      question: `${changed ? "Replace" : "Save"} ${scope} memory?`,
      target: [section, scope === "PATH" ? cwd : name, `${slug}.md`, request.title.trim()].join(" · "),
      note: { file: note, before: original, after: noteText },
      // The index preview only needs the edited lines, not the project's unrelated notes.
      index: existing ? { file: index, before: entry.oldText, after: entry.newText } :
        { file: index, after },
      allowSession: required === "ask",
    });
    remember = required === "ask" && decision === "session";
    if (decision !== "once" && !remember) {
      throw new Error(`Memory change not approved. No files written.\n${destination}`);
    }
  }

  try {
    await commit(target, prior, noteText, after, () => {
      const current = access.policy();
      if (current.mode !== mode) throw new Error("Permission mode changed; review again.");
      return current;
    }, access.queue);
  } catch (error) {
    throw new Error(`Incomplete save: ${String(error)}\n${destination}`);
  }
  if (remember) approvals.remember(scope, grantKey);
  return destination;
}
