// /branch NAME: copy this session's current branch, root to here, into a new named session that
// stands alone (no parent link), and switch to it. The original session is left untouched.
// Pi's /clone and --fork record the original as the copy's parent, so /resume nests the copy
// under it; this command drops that link.
import * as fs from "node:fs";
import { type ExtensionAPI, SessionManager } from "@earendil-works/pi-coding-agent";

// Remove the parent link from a session file's header, its first line.
function detach(file: string): void {
  const lines = fs.readFileSync(file, "utf-8").split("\n");
  const header = JSON.parse(lines[0] ?? "") as { type?: unknown; parentSession?: unknown };
  if (header.type !== "session") throw new Error(`No session header in ${file}`);
  delete header.parentSession;
  lines[0] = JSON.stringify(header);
  fs.writeFileSync(file, lines.join("\n"));
}

export default function sessionBranch(pi: ExtensionAPI): void {
  pi.registerCommand("branch", {
    description: "Copy this session's history into a new, standalone session named NAME",
    handler: async (args, ctx) => {
      const name = args.replace(/[\r\n]+/g, " ").trim();
      if (!name) {
        ctx.ui.notify("Usage: /branch NAME", "error");
        return;
      }
      if (!ctx.isIdle()) {
        ctx.ui.notify("Wait until the current run finishes, then /branch again.", "error");
        return;
      }
      const source = ctx.sessionManager.getSessionFile();
      const leaf = ctx.sessionManager.getLeafId();
      if (!source || !fs.existsSync(source) || !leaf) {
        ctx.ui.notify("Nothing to copy yet: this session has not been saved.", "error");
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
}
