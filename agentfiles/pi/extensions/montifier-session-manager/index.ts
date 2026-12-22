// Session commands:
//   /branch NAME         copy this session's current branch, root to here, into a new session
//                        named NAME, in the same working directory
//   /copy-session PATH   copy this whole session into the working directory PATH
// /branch switches to its copy. /copy-session stays in this session: after a switch, everything
// typed would land in the copy. The original session is left untouched. Each copy stands alone
// (no parent link): Pi's /clone, /fork and --fork record the original as the copy's parent, so
// /resume nests the copy under it.
import * as fs from "node:fs";
import * as path from "node:path";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import {
  type ExtensionAPI, type ExtensionCommandContext, SessionManager,
} from "@earendil-works/pi-coding-agent";
import { expandHome } from "../../shared/paths.ts";

// Most directories offered per completion.
const MaxCompletions = 50;

// Remove the parent link from a session file's header, its first line.
function detach(file: string): void {
  const lines = fs.readFileSync(file, "utf-8").split("\n");
  const header = JSON.parse(lines[0] ?? "") as { type?: unknown; parentSession?: unknown };
  if (header.type !== "session") throw new Error(`No session header in ${file}`);
  delete header.parentSession;
  lines[0] = JSON.stringify(header);
  fs.writeFileSync(file, lines.join("\n"));
}

// The saved session file to copy, or undefined after telling the user why not.
function copySource(ctx: ExtensionCommandContext, command: string): string | undefined {
  if (!ctx.isIdle()) {
    ctx.ui.notify(`Wait until the current run finishes, then /${command} again.`, "error");
    return undefined;
  }
  const source = ctx.sessionManager.getSessionFile();
  if (!source || !fs.existsSync(source)) {
    ctx.ui.notify("Nothing to copy yet: this session has not been saved.", "error");
    return undefined;
  }
  return source;
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function realPath(target: string): string | undefined {
  try {
    return fs.realpathSync(target);
  } catch {
    return undefined;
  }
}

// A directory argument: one pair of surrounding quotes dropped, `~` expanded, relative to `cwd`,
// then resolved to its real path. Pi started in a directory sees its real path as the working
// directory, so a copy reached through a symlink lands with that directory's other sessions.
// Undefined when it does not exist.
function directoryArgument(args: string, cwd: string): string | undefined {
  let typed = args.trim();
  const quoted = /^(["'])(.*)\1$/.exec(typed);
  if (quoted) typed = quoted[2];
  return realPath(path.resolve(cwd, expandHome(typed)));
}

// Directories, symlinked ones included, that complete the last path segment typed so far.
// Dot directories are offered once a dot is typed.
function completeDirectories(prefix: string, cwd: string): AutocompleteItem[] | null {
  const typed = prefix.trimStart();
  if (typed === "~") return [{ value: "~/", label: "~/" }];
  const cut = typed.lastIndexOf("/");
  const head = typed.slice(0, cut + 1);
  const partial = typed.slice(cut + 1);
  const dir = path.resolve(cwd, expandHome(head || "."));
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const items = entries
    .filter((entry) => entry.name.startsWith(partial) &&
      (partial.startsWith(".") || !entry.name.startsWith(".")))
    .filter((entry) => entry.isDirectory() ||
      (entry.isSymbolicLink() && isDirectory(path.join(dir, entry.name))))
    .map((entry) => entry.name)
    .sort()
    .slice(0, MaxCompletions)
    .map((name) => ({ value: `${head}${name}/`, label: `${name}/` }));
  return items.length ? items : null;
}

// The custom session directory (--session-dir, env or setting), or undefined for Pi's default
// one per working directory. Pi's extension type leaves the method out; the object has it.
function customSessionDir(ctx: ExtensionCommandContext): string | undefined {
  const manager = ctx.sessionManager as { getCustomSessionDir?: () => string | undefined };
  return typeof manager.getCustomSessionDir === "function" ?
    manager.getCustomSessionDir() : undefined;
}

export default function sessionCommands(pi: ExtensionAPI): void {
  // Completion gets no context; relative paths complete against the session's directory.
  let cwd = process.cwd();
  pi.on("session_start", (_event, ctx) => {
    cwd = ctx.cwd;
  });

  pi.registerCommand("branch", {
    description: "Copy this session's history into a new, standalone session named NAME",
    handler: async (args, ctx) => {
      const name = args.replace(/[\r\n]+/g, " ").trim();
      if (!name) {
        ctx.ui.notify("Usage: /branch NAME", "error");
        return;
      }
      const source = copySource(ctx, "branch");
      const leaf = ctx.sessionManager.getLeafId();
      if (!source) return;
      if (!leaf) {
        ctx.ui.notify("Nothing to copy yet: this session has no entries.", "error");
        return;
      }

      let target: string | undefined;
      try {
        // Pi's own branch copy, so labels and compaction entries come out as /clone writes them.
        const copy = SessionManager.open(source, ctx.sessionManager.getSessionDir(), ctx.cwd);
        target = copy.createBranchedSession(leaf);
        if (!target || !fs.existsSync(target)) throw new Error("the copy has no conversation to save");
        copy.appendSessionInfo(name);
        detach(target);
      } catch (error) {
        ctx.ui.notify(`Could not branch: ${String(error)}`, "error");
        return;
      }

      const result = await ctx.switchSession(target, {
        withSession: async (next) => next.ui.notify(`Branched into "${name}"`, "info"),
      });
      if (result.cancelled) {
        ctx.ui.notify(`Branch "${name}" saved at ${target}, but the switch was cancelled.`, "warning");
      }
    },
  });

  pi.registerCommand("copy-session", {
    description: "Copy this whole session into the working directory PATH; stay in this one",
    getArgumentCompletions: (prefix) => completeDirectories(prefix, cwd),
    handler: async (args, ctx) => {
      if (!args.trim()) {
        ctx.ui.notify("Usage: /copy-session PATH", "error");
        return;
      }
      const source = copySource(ctx, "copy-session");
      if (!source) return;
      const target = directoryArgument(args, ctx.cwd);
      if (!target || !isDirectory(target)) {
        ctx.ui.notify(`Not a directory: ${args.trim()}`, "error");
        return;
      }
      if (target === realPath(ctx.cwd)) {
        ctx.ui.notify("That is this session's own directory; /branch copies a session here.", "error");
        return;
      }

      let copy: string | undefined;
      try {
        // Pi's own copy into another directory, the one /resume offers when a session's
        // directory is gone: every entry, a new ID, the header's cwd set to `target`.
        copy = SessionManager.forkFrom(source, target, customSessionDir(ctx)).getSessionFile();
        if (!copy) throw new Error("the copy was not saved");
        detach(copy);
      } catch (error) {
        if (copy) fs.rmSync(copy, { force: true });
        ctx.ui.notify(`Could not copy: ${String(error)}`, "error");
        return;
      }

      ctx.ui.notify(`Copy created in ${target}: ${copy}\nStill in this session. To use the ` +
        `copy, start Pi in ${target} and /resume it.`, "info");
    },
  });
}
