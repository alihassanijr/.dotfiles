// Session grants for a directory, on request: /allow-dir-r, /allow-dir-rw, /allow-scratch-r and
// /allow-scratch-rw. No extension can grant the engine's path or outside-directory asks, and a
// command cannot run a tool. So the command asks the agent to call allow_dir, which probes the
// directory with ordinary tool calls: the engine asks as usual and suggests the directory itself
// for the session. Nothing is written: an edit or write of a directory fails once approved.
import * as fs from "node:fs";
import * as path from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import {
  type ExtensionAPI, type ExtensionCommandContext, getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { expandHome } from "../../shared/paths.ts";
import { workspaceScratch } from "../../shared/scratch.ts";
import { engineService } from "./modes.ts";

const ToolName = "allow_dir";
type Access = "r" | "rw";

interface Probe {
  tool: string;
  args: Record<string, unknown>;
  // What the probe asks about, and what the engine allows once it is granted for the session.
  checks: { surface: string; label: string }[];
}

// The probes for a directory. Reads inside the project are allowed by the rulebook already.
function probes(dir: string, access: Access, outside: boolean): Probe[] {
  const list: Probe[] = [];
  if (outside) {
    list.push({
      tool: "ls", args: { path: dir, limit: 1 },
      checks: [{ surface: "external_directory_read", label: "read outside the project" }],
    });
  }
  if (access === "rw") {
    const writeOutside = outside ?
      [{ surface: "external_directory_write", label: "write outside the project" }] : [];
    list.push({
      tool: "edit", args: { path: dir, edits: [{ oldText: "allow_dir probe", newText: "-" }] },
      checks: [...writeOutside, { surface: "edit", label: "edit" }],
    });
    list.push({
      tool: "write", args: { path: dir, content: "" },
      checks: [...writeOutside, { surface: "write", label: "write" }],
    });
  }
  return list;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

// This working directory's scratch folder, shared by its sessions.
function workdirScratch(ctx: ExtensionCommandContext): string {
  const sessionId = ctx.sessionManager.getSessionId();
  return path.dirname(workspaceScratch(getAgentDir(), ctx.cwd, sessionId, true));
}

/** Registers allow_dir and the commands that ask the agent to call it. */
export function registerGrants(pi: ExtensionAPI): void {
  pi.registerTool({
    name: ToolName,
    label: "Allow directory",
    description: "Ask the user's permission engine to allow a directory for this session, by " +
      "probing it with harmless tool calls. The user approves or denies each prompt.",
    promptSnippet: "Ask the permission engine to allow a directory for this session",
    promptGuidelines: [
      `Call ${ToolName} only when the user asked to allow a directory, e.g. with /allow-dir-r, ` +
      "/allow-dir-rw, /allow-scratch-r or /allow-scratch-rw; never on your own initiative.",
    ],
    exposure: "model-only",
    executionMode: "sequential",
    // Not `path`: the engine gates any tool's `input.path` itself, and for a tool that proves no
    // direction its session grant covers read and write. Only the probes, which do prove one,
    // may ask about the directory.
    parameters: Type.Object({
      dir: Type.String({ description: "Directory to allow" }),
      access: StringEnum(["r", "rw"] as const, { description: "r: read; rw: read and write" }),
    }, { additionalProperties: false }),
    async execute(_toolCallId, { dir: raw, access }, _signal, _update, ctx) {
      const dir = path.resolve(ctx.cwd, expandHome(raw));
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error(`Not a directory: ${dir}`);
      }
      const engine = engineService(ctx.sessionManager.getSessionId());
      if (!engine) throw new Error("The permission engine is not loaded; nothing to grant.");
      // Ask about a file inside the directory: a session grant covers the directory's contents.
      const sample = path.join(dir, "allow-dir-probe");
      const state = (surface: string) => engine.checkPermission(surface, sample).state;
      const outside = !isInside(ctx.cwd, dir);
      const planned = probes(dir, access, outside);
      const lines: string[] = [];
      for (const probe of planned) {
        // Skip a probe whose every question is already settled: no prompt for nothing.
        if (probe.checks.every(({ surface }) => state(surface) !== "ask")) continue;
        const outcome = await ctx.executeTool(probe.tool, probe.args);
        // A probe the engine blocked never ran.
        if (outcome.durationMs === undefined && outcome.isError) {
          lines.push(`${probe.tool}: refused at the prompt`);
        }
      }
      // Report the write side as well, whatever was asked, so a grant wider than asked shows.
      const report = [
        ...probes(dir, "rw", outside).flatMap(({ checks }) => checks),
        ...(outside ? [] : [{ surface: "read", label: "read" }]),
      ];
      const reported = new Set<string>();
      for (const { surface, label } of report) {
        if (reported.has(surface)) continue;
        reported.add(surface);
        const now = state(surface);
        lines.push(`${label}: ${now === "allow" ? "allowed" : now === "deny" ? "denied by a rule" :
          "still asks"}`);
      }
      return {
        content: [{ type: "text", text: [`${dir}:`, ...lines.map((line) => `- ${line}`)].join("\n") }],
        details: undefined,
      };
    },
  });

  // A command cannot run a tool: hand the request to the agent, as the user's own message.
  const request = (ctx: ExtensionCommandContext, dir: string, access: Access) => {
    const what = access === "rw" ? "reading and writing" : "reading";
    const text = `Allow ${dir} for ${what} this session: call ${ToolName} with dir ` +
      `${JSON.stringify(dir)} and access "${access}", then report its result. Nothing else.`;
    ctx.ui.notify(`Asking the agent to probe ${dir}. Choose s or b at each prompt to keep it for ` +
      "the session.", "info");
    if (ctx.isIdle()) pi.sendUserMessage(text);
    else pi.sendUserMessage(text, { deliverAs: "followUp" });
  };

  for (const access of ["r", "rw"] as const) {
    pi.registerCommand(`allow-dir-${access}`, {
      description: `Allow a directory for ${access === "rw" ? "reading and writing" : "reading"} ` +
        "this session, through the permission prompts",
      handler: async (args, ctx) => {
        const raw = args.trim();
        if (!raw) {
          ctx.ui.notify(`Usage: /allow-dir-${access} PATH`, "error");
          return;
        }
        const dir = path.resolve(ctx.cwd, expandHome(raw));
        if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
          ctx.ui.notify(`Not a directory: ${dir}`, "error");
          return;
        }
        request(ctx, dir, access);
      },
    });
    pi.registerCommand(`allow-scratch-${access}`, {
      description: `Allow this working directory's scratch folder for ${access === "rw" ?
        "reading and writing" : "reading"} this session, through the permission prompts`,
      handler: async (_args, ctx) => {
        let dir: string;
        try {
          dir = workdirScratch(ctx);
        } catch (error) {
          ctx.ui.notify(`No usable scratch folder: ${String(error)}`, "error");
          return;
        }
        request(ctx, dir, access);
      },
    });
  }
}
