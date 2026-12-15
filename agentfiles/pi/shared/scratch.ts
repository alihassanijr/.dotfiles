import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

// Pi and the permission reviewer must agree on the physical workspace, including on resume.
export function workspaceScratch(agentDir: string, cwd: string, sessionId: string, create = false) {
  if (!sessionId) throw new Error("Scratch requires a session ID");
  const physical = fs.realpathSync(cwd);
  // Pi-style workdir labels can collide. Include the full path in the session hash too.
  const label = physical.slice(1).replace(/[^A-Za-z0-9._-]/g, "-").slice(-240);
  const key = createHash("sha256").update(physical).update("\0").update(sessionId)
    .digest("hex").slice(0, 12);
  const base = path.join(fs.realpathSync(agentDir), "scratch");
  const workspace = path.join(base, `--${label}--`);
  const root = path.join(workspace, key);
  for (const dir of [base, workspace, root]) {
    if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const info = fs.lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0 ||
        fs.realpathSync(dir) !== dir) {
      throw new Error(`Expected a private scratch directory: ${dir}`);
    }
  }
  return root;
}

// Check the engine's resolved target. Never extend a scratch grant to a linked file or directory.
export function isScratchFile(agentDir: string, cwd: string, sessionId: string,
  target: string): boolean {
  const root = workspaceScratch(agentDir, cwd, sessionId);
  if (!target.startsWith(root + path.sep) || path.resolve(target) !== target) return false;
  let current = root;
  for (const part of path.relative(root, target).split(path.sep)) {
    current = path.join(current, part);
    const info = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!info) return true; // A new file below the last verified directory.
    if (current === target) return info.isFile() && info.nlink === 1;
    if (!info.isDirectory()) return false;
  }
  return false;
}
