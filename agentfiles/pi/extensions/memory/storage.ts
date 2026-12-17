// Memory roots and index syntax, shared by the loader and the /project commands. Notes are
// written with Pi's ordinary file tools, under the permission engine like any other file.
import * as fs from "node:fs";
import * as path from "node:path";

export type Scope = "PATH" | "PROJECT" | "GLOBAL";

export const IndexName = "MEMORY.md";
export const EmptyIndex = "# ALWAYS READ\n\n# Context-dependent\n";
export const HeadingLine = /^#+\s+(.*)$/;
export const EntryLine = /^\s*-\s*\[([^\]]+)\]\(([^)]+)\)\s*(.*)$/;
// Keep the selected project from walking out of its directory.
export const ProjectName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const pathName = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, "-");
const Parent = { PATH: "memory-paths", PROJECT: "memory-projects", GLOBAL: "memory" };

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

