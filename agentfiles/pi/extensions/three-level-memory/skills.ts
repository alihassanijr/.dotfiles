// Skills whose full text joins the system prompt in every session, as `<name>_skill` sections.
// Pi itself loads a skill only on demand. The list lives in config.json beside this extension.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contentText } from "@earendil-works/pi-ai";
import { getAgentDir, type ExtensionContext } from "@earendil-works/pi-coding-agent";

export interface AutoSkill {
  name: string;
  // Standalone user messages that turn the skill off, or back on, for this session branch.
  off: string[];
  on: string[];
}

const SkillName = /^[a-z0-9][a-z0-9-]*$/;

export function configFile(): string {
  // Beside this file, whatever the installer names the extension's directory.
  return fileURLToPath(new URL("./config.json", import.meta.url));
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// No config means no auto-loaded skills. A malformed one is reported and loads none of them.
export function readAutoSkills(ctx: ExtensionContext): AutoSkill[] {
  let raw: string;
  try {
    raw = readFileSync(configFile(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    if (ctx.hasUI) ctx.ui.notify(`memory: cannot read ${configFile()}: ${String(error)}`, "warning");
    return [];
  }
  try {
    const list = (JSON.parse(raw) as { autoLoadSkills?: unknown }).autoLoadSkills ?? [];
    if (!Array.isArray(list)) throw new Error("autoLoadSkills must be a list");
    return list.map((entry) => {
      const { name, off = [], on = [] } = (entry ?? {}) as Partial<AutoSkill>;
      if (typeof name !== "string" || !SkillName.test(name) || !isTextList(off) || !isTextList(on)) {
        throw new Error(`invalid entry ${JSON.stringify(entry)}`);
      }
      return { name, off, on };
    });
  } catch (error) {
    if (ctx.hasUI) ctx.ui.notify(`memory: ignoring ${configFile()}: ${String(error)}`, "warning");
    return [];
  }
}

export function readSkill(ctx: ExtensionContext, name: string): string {
  const file = join(getAgentDir(), "skills", name, "SKILL.md");
  try {
    return readFileSync(file, "utf8").trim();
  } catch (error) {
    if (ctx.hasUI) ctx.ui.notify(`Cannot load ${file}: ${String(error)}`, "warning");
    return "";
  }
}

// Only standalone mode requests count, not a discussion or quotation of a command.
export function skillRequest(skill: AutoSkill, text: string): boolean | undefined {
  const request = text.trim().replace(/[.!]$/, "").toLowerCase();
  if (skill.off.some((phrase) => phrase.toLowerCase() === request)) return false;
  if (skill.on.some((phrase) => phrase.toLowerCase() === request)) return true;
  if (request === `/${skill.name}` || request === `/skill:${skill.name}`) return true;
  if (text.trim().startsWith(`<skill name="${skill.name}" location="`)) return true;
  return undefined;
}

// Compaction keeps original user messages on the branch, even if its summary omits a mode switch.
export function branchUses(skill: AutoSkill, ctx: ExtensionContext): boolean {
  const branch = ctx.sessionManager.getBranch();
  for (let index = branch.length - 1; index >= 0; index--) {
    const entry = branch[index];
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const enabled = skillRequest(skill, contentText(entry.message.content));
    if (enabled !== undefined) return enabled;
  }
  return true;
}
