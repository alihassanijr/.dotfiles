// Only save_memory uses these mutations. Keep ordinary file tools and their gates independent.
import * as fs from "node:fs";
import * as path from "node:path";
import { checkFile, type Policy, type Scope } from "./approval.ts";

export const IndexName = "MEMORY.md";
// Keep the selected project from walking out of its directory.
export const ProjectName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const pathName = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, "-");
const NoFollow = fs.constants.O_NOFOLLOW;
const Parent = { PATH: "memory-paths", PROJECT: "memory-projects", GLOBAL: "memory" };

export interface Target {
  agentDir: string;
  cwd: string;
  scope: Scope;
  name: string;
  slug: string;
}

function checkDirectory(dir: string): void {
  const info = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw new Error(`Unexpected memory directory or link: ${dir}`);
}

// Resolve the trusted agent directory once per check. PATH and local projects stay link-free.
export function localRoot(agentDir: string, scope: Scope, name: string): string {
  const agentRoot = fs.realpathSync(agentDir);
  const base = path.join(agentRoot, Parent[scope]);
  checkDirectory(base);
  if (scope === "PATH" ? !/^[-A-Za-z0-9]+$/.test(name) : !ProjectName.test(name)) {
    throw new Error("Invalid memory root name.");
  }
  const root = path.join(base, name);
  if (scope === "PROJECT" && fs.lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink()) {
    // Accept one direct installer link to an existing, same-named project outside Pi's state.
    const resolved = fs.realpathSync(root);
    if (fs.readlinkSync(root) !== resolved || resolved.startsWith(agentRoot + path.sep) ||
        path.basename(path.dirname(resolved)) !== Parent.PROJECT || path.basename(resolved) !== name) {
      throw new Error(`Unexpected memory directory or link: ${root}`);
    }
    checkDirectory(resolved);
    return resolved;
  }
  if (scope === "GLOBAL") {
    const resolved = fs.realpathSync(root);
    checkDirectory(resolved);
    return resolved;
  }
  checkDirectory(root);
  return root;
}

function paths(target: Target) {
  const { scope, agentDir, name, slug } = target;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Use a kebab-case slug.");
  const logical = localRoot(agentDir, scope, name);
  let root = logical;
  if (scope === "GLOBAL") {
    // The installer can link MEMORY.md and memory/ separately into the same dotfiles tree.
    const index = path.join(logical, IndexName);
    const notes = path.join(logical, "memory");
    if (fs.lstatSync(index, { throwIfNoEntry: false })?.isSymbolicLink() ||
        fs.lstatSync(notes, { throwIfNoEntry: false })?.isSymbolicLink()) {
      const realIndex = fs.realpathSync(index);
      root = path.dirname(realIndex);
      if (realIndex !== path.join(root, IndexName) ||
          fs.realpathSync(notes) !== path.join(root, "memory")) {
        throw new Error("GLOBAL links must point at a matching MEMORY.md and memory/ pair.");
      }
    }
  }
  const notes = path.join(root, "memory");
  checkDirectory(notes);
  const note = path.join(notes, `${slug}.md`);
  const index = path.join(root, IndexName);
  const alias = path.join(agentDir, Parent[scope], name);
  const lock = path.join(root, ".save_memory.lock");
  return { root, notes, note, index, alias, lock };
}

function read(file: string): string | undefined {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return undefined;
  if (!info.isFile() || info.nlink !== 1) throw new Error(`Unsafe memory file or link: ${file}`);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | NoFollow | fs.constants.O_NONBLOCK);
  try {
    const current = fs.fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1 || current.dev !== info.dev ||
        current.ino !== info.ino || current.size > 50 * 1024) {
      throw new Error(`Unsafe, changed or oversized memory file: ${file}`);
    }
    const bytes = fs.readFileSync(fd);
    const text = bytes.toString("utf8");
    if (bytes.length !== current.size || !bytes.equals(Buffer.from(text))) {
      throw new Error(`Incomplete or invalid UTF-8 read: ${file}`);
    }
    return text;
  } finally {
    fs.closeSync(fd);
  }
}

// Check before reading, again after any UI/queue wait, and immediately before committing.
export function inspect(target: Target, policy: Policy) {
  const files = paths(target);
  const cwd = fs.realpathSync(target.cwd);
  let protectedAsk = false;
  for (const file of [files.note, files.index, files.lock]) {
    const action = file !== files.lock && fs.existsSync(file) ? "edit" : "write";
    const alias = path.join(files.alias, path.relative(files.root, file));
    for (const value of new Set([alias, file])) {
      // A tracked project and its installed alias can be on opposite sides of the cwd.
      const relative = path.relative(cwd, value);
      const outside = relative === ".." || relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative);
      if (file !== files.lock && checkFile(policy, value, "read", outside)) protectedAsk = true;
      if (checkFile(policy, value, action, outside)) protectedAsk = true;
    }
  }
  return { ...files, protectedAsk, original: read(files.note), existing: read(files.index) };
}

// Create exclusively. For updates, validate the actual descriptor before touching its contents.
function store(file: string, before: string | undefined, after: string): void {
  if (before === after) return;
  const dir = path.dirname(file);
  if (fs.realpathSync(dir) !== dir) throw new Error(`Memory directory changed: ${dir}`);
  const flags = fs.constants.O_RDWR | NoFollow | fs.constants.O_NONBLOCK |
    (before === undefined ? fs.constants.O_CREAT | fs.constants.O_EXCL : 0);
  const fd = fs.openSync(file, flags, 0o600);
  try {
    const info = fs.fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || (before !== undefined &&
        (info.size !== Buffer.byteLength(before) || fs.readFileSync(fd, "utf8") !== before))) {
      throw new Error(`File changed during save: ${file}`);
    }
    const bytes = Buffer.from(after);
    let offset = 0;
    while (offset < bytes.length) {
      const written = fs.writeSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!written) throw new Error(`Short write: ${file}`);
      offset += written;
    }
    fs.ftruncateSync(fd, offset);
  } finally {
    fs.closeSync(fd);
  }
}

// Pi's file mutation queues coordinate tools in one process. An exclusive lock also protects the
// shared index across Pi processes. Never hold either lock while waiting for user input.
export async function commit(target: Target, prior: ReturnType<typeof inspect>, noteText: string,
  indexText: string, currentPolicy: () => Policy,
  queue: (file: string, action: () => Promise<void>) => Promise<void>): Promise<void> {
  const validate = () => {
    const current = inspect(target, currentPolicy());
    if (current.root !== prior.root || current.original !== prior.original ||
        current.existing !== prior.existing || (current.protectedAsk && !prior.protectedAsk)) {
      throw new Error("Memory or policy changed during review. Review again.");
    }
  };
  await queue(prior.index, async () => {
    // Reject a newly linked note before Pi resolves its queue key (it could alias the index).
    validate();
    await queue(prior.note, async () => {
      validate();
      writePair(prior, noteText, indexText, validate);
    });
  });
}

function writePair(prior: ReturnType<typeof inspect>, noteText: string, indexText: string,
  validate: () => void): void {
  fs.mkdirSync(prior.root, { recursive: true, mode: 0o700 });
  const lock = prior.lock;
  if (fs.realpathSync(prior.root) !== prior.root) throw new Error("Memory root changed.");
  const fd = fs.openSync(lock, "wx", 0o600);
  try {
    checkDirectory(prior.notes);
    fs.mkdirSync(prior.notes, { recursive: true, mode: 0o700 });
    validate();
    store(prior.note, prior.original, noteText);
    if (read(prior.note) !== noteText) throw new Error("Note verification failed.");
    try {
      if (fs.realpathSync(prior.root) !== prior.root) throw new Error("Memory root changed.");
      store(prior.index, prior.existing, indexText);
      if (read(prior.index) !== indexText) throw new Error("Index verification failed.");
      if (read(prior.note) !== noteText) throw new Error("Note changed during save.");
    } catch (error) {
      throw new Error(`Note verified before index step. ${String(error)}`);
    }
  } finally {
    const held = fs.fstatSync(fd);
    fs.closeSync(fd);
    const current = fs.lstatSync(lock, { throwIfNoEntry: false });
    if (current?.dev === held.dev && current.ino === held.ino) fs.unlinkSync(lock);
  }
}
