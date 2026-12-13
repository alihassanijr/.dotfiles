import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contentText } from "@earendil-works/pi-ai";
import { getAgentDir, type ExtensionContext } from "@earendil-works/pi-coding-agent";

export function readTmnt(ctx: ExtensionContext): string {
  const file = join(getAgentDir(), "skills", "tmnt", "SKILL.md");
  try {
    return readFileSync(file, "utf8").trim();
  } catch (error) {
    if (ctx.hasUI) ctx.ui.notify(`Cannot load ${file}: ${String(error)}`, "warning");
    return "";
  }
}

// Only standalone mode requests count, not a discussion or quotation of a command.
export function tmntRequest(text: string): boolean | undefined {
  const request = text.trim();
  if (/^(?:stop tmnt|normal mode)[.!]?$/i.test(request)) return false;
  if (/^(?:tmnt mode|use tmnt|talk like ninja|\/(?:skill:)?tmnt)[.!]?$/i.test(request)) return true;
  if (request.startsWith('<skill name="tmnt" location="')) return true;
  return undefined;
}

// Compaction keeps original user messages on the branch, even if its summary omits a mode switch.
export function branchUsesTmnt(ctx: ExtensionContext): boolean {
  const branch = ctx.sessionManager.getBranch();
  for (let index = branch.length - 1; index >= 0; index--) {
    const entry = branch[index];
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const enabled = tmntRequest(contentText(entry.message.content));
    if (enabled !== undefined) return enabled;
  }
  return true;
}
