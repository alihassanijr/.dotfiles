// Permission modes for pi, on top of the @gotgenes/pi-permission-system engine.
//
// The engine answers every tool call with allow, ask or deny from its rulebook
// (~/.pi/agent/extensions/pi-permission-system/config.json). It has no modes. This module
// registers as a reviewer in the engine's authorizer chain (the rulebook names it under
// `authorizerChain`): the engine hands it each "ask", and it says yes or passes the ask on to
// the user, by the session's mode.
//
//   manual     every ask goes to the user.
//   auto-edit  edit and write inside the project run; everything else goes to the user.
//   auto-run   auto-edit, web lookups, selected MCP server tools, and plain catch-all shell units.
//              A command a named rule asked about (`git *`, ...) still goes to the user.
//
// Set with `pi --perm <mode>` or `/perm <mode>`, or cycled with Shift+Tab; default manual. Per
// session, in memory.
// Deny rules never reach a reviewer, and the engine does not take a reviewer's yes for an ask
// about a protected path or a path outside the project. If this module is not attached, every
// ask goes to the user.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type Mode = "manual" | "auto-edit" | "auto-run";

// The slice of the engine's types used here (its dist/public.d.ts, version 51.1.0).
interface AskingUnit {
  command: string;
  matchedPattern?: string;
  floor?: string;
}

interface AskDetails {
  toolName?: string;
  origin?: { layer: string };
  forwarding?: unknown;
  ruleFloor?: string;
  path?: string;
  target?: string;
  accessIntent?: { surface: string; matchValues?: string[]; askingUnits?: AskingUnit[] };
}

type Verdict =
  | { kind: "allow" }
  | { kind: "defer" }
  | { kind: "allow_units"; units: readonly string[] };

interface EngineService {
  registerAuthorizer(
    name: string,
    authorize: (details: AskDetails) => Promise<Verdict>,
  ): () => void;
}

const Modes: readonly Mode[] = ["manual", "auto-edit", "auto-run"];
const FlagName = "perm";
const ReviewerName = "paranoia-blues";
const EditSurfaces = new Set(["edit", "write"]);
const WebTools = new Set(["web_search", "fetch_content", "get_search_content"]);
const McpToolsFlag = "auto-run-mcp-tools";
const CatchAll = "*";
const CycleKey = "shift+tab";
// Footer text per mode: a pause sign while every ask comes to the user, a play sign once some
// are answered here; green, orange, red by how much runs unasked.
const ModeLooks: Record<Mode, { glyph: string; color: "success" | "warning" | "error" }> = {
  manual: { glyph: "⏸", color: "success" },
  "auto-edit": { glyph: "⏵⏵", color: "warning" },
  "auto-run": { glyph: "⏵⏵", color: "error" },
};
// Process-wide slot the engine publishes its per-session services in, and the event it
// announces them with.
const EngineServices = Symbol.for("@gotgenes/pi-permission-system:session-services");
const EngineReady = "permissions:ready";

/** The engine's service for a session, or undefined when the engine is not loaded there. */
export function engineService(sessionId: string): EngineService | undefined {
  const services = (globalThis as Record<symbol, unknown>)[EngineServices];
  if (!(services instanceof Map)) return undefined;
  return services.get(sessionId) as EngineService | undefined;
}

function isMode(value: unknown): value is Mode {
  return typeof value === "string" && (Modes as readonly string[]).includes(value);
}

function expandHome(rawPath: string): string {
  if (rawPath === "~") return os.homedir();
  if (rawPath.startsWith("~/")) return path.join(os.homedir(), rawPath.slice(2));
  return rawPath;
}

// Symlinks resolved through the deepest existing ancestor, so a link that leaves the project is
// judged by where it points, also for a file that does not exist yet.
function resolveTarget(cwd: string, rawPath: string): string {
  let existing = path.resolve(cwd, expandHome(rawPath));
  const missing: string[] = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  try {
    return path.join(fs.realpathSync(existing), ...missing);
  } catch {
    return path.join(existing, ...missing);
  }
}

function isInside(target: string, root: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

// An edit or write the tool rule asked about, aimed inside the project. Checked here as well,
// not left to the engine's boundary rule alone.
function isProjectEdit(details: AskDetails, cwd: string): boolean {
  const intent = details.accessIntent;
  if (!intent || !EditSurfaces.has(intent.surface)) return false;
  const rawPath = details.path ?? details.target ?? intent.matchValues?.[0];
  if (!rawPath) return false;

  const projectRoot = resolveTarget(cwd, ".");
  // A project at HOME or above would make every dotfile "inside": then nothing counts as inside.
  if (isInside(resolveTarget(cwd, "~"), projectRoot)) return false;
  return isInside(resolveTarget(cwd, rawPath), projectRoot);
}

// A shell command the rulebook asked about only through its catch-all, with nothing that hides
// what runs: no wrapper or parse floor, no variable or substitution, no command given by path.
function isPlainCatchAll(unit: AskingUnit): boolean {
  if (unit.matchedPattern !== CatchAll || unit.floor) return false;
  if (/[$`]/.test(unit.command)) return false;
  const firstWord = unit.command.trim().split(/\s+/)[0] ?? "";
  return !firstWord.includes("/");
}

// Grant only the local tool gate's default ask, never a path gate, explicit rule or forwarded ask.
function isAutoRunNetworkTool(
  details: AskDetails,
  pi: ExtensionAPI,
  mcpTools: ReadonlySet<string>,
): boolean {
  if (details.origin?.layer !== "default" || details.ruleFloor || details.forwarding) return false;
  const name = details.toolName;
  const surface = details.accessIntent?.surface;
  if (!name || !surface) return false;
  const web = surface === name && WebTools.has(name);
  if (!web && !(surface === "mcp" && mcpTools.has(name))) return false;

  const tool = pi.getAllTools().find((entry) => entry.name === name);
  if (!tool || tool.sourceInfo.scope !== "user") return false;
  if (web) return tool.sourceInfo.source === "npm:@kvidzibo/pi-web-access@0.3.0";
  // The gateway also installs servers and saves scripts. Only a concrete tool registered by
  // the pinned adapter under a server namespace qualifies, never its local script namespace.
  const namespace = tool.namespace?.name;
  return tool.sourceInfo.source === "npm:pi-mcp-adapter@7.0.1" && namespace !== undefined &&
    namespace.startsWith("mcp__") && namespace !== "mcp__script" && name.startsWith(`${namespace}__`);
}

function review(
  details: AskDetails,
  mode: Mode,
  cwd: string,
  pi: ExtensionAPI,
  mcpTools: ReadonlySet<string>,
): Verdict {
  if (mode === "manual") return { kind: "defer" };
  if (isProjectEdit(details, cwd)) return { kind: "allow" };
  if (mode !== "auto-run") return { kind: "defer" };
  if (isAutoRunNetworkTool(details, pi, mcpTools)) return { kind: "allow" };
  if (details.accessIntent?.surface !== "bash") return { kind: "defer" };

  // A chain is approved unit by unit; what is left over is what the user gets asked about.
  const units = details.accessIntent.askingUnits ?? [];
  const approved = units.filter(isPlainCatchAll).map((unit) => unit.command);
  if (approved.length === 0) return { kind: "defer" };
  if (approved.length === units.length) return { kind: "allow" };
  return { kind: "allow_units", units: approved };
}

/**
 * Registers the `--perm` flag, the `/perm` command, the Shift+Tab cycle and the reviewer in the
 * engine's chain.
 */
export function registerModes(pi: ExtensionAPI): void {
  let mode: Mode = "manual";
  const mcpTools = new Set<string>();
  let cwd = process.cwd();
  let detach: (() => void) | undefined;

  const showMode = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI) return;
    const look = ModeLooks[mode];
    const theme = ctx.ui.theme;
    ctx.ui.setStatus(
      FlagName,
      theme.fg(look.color, `${look.glyph} ${mode}`) + theme.fg("dim", ` (${CycleKey} to cycle)`),
    );
  };

  // Free only while keybindings.json unbinds `app.thinking.cycle`; pi skips the shortcut otherwise.
  pi.registerShortcut(CycleKey, {
    description: "Cycle the permission mode",
    handler: async (ctx) => {
      mode = Modes[(Modes.indexOf(mode) + 1) % Modes.length] ?? "manual";
      showMode(ctx);
    },
  });

  pi.registerFlag(FlagName, {
    description: `Permission mode: ${Modes.join(" | ")}`,
    type: "string",
    default: "manual",
  });

  pi.registerFlag(McpToolsFlag, {
    description: "Exact MCP server tool names to allow in auto-run (comma-separated; no wildcards)",
    type: "string",
  });

  // Every session start (also /new, /resume, /reload) goes back to the flag's mode.
  pi.on("session_start", (_event, ctx) => {
    const requested = pi.getFlag(FlagName);
    mode = isMode(requested) ? requested : "manual";
    cwd = ctx.cwd;
    mcpTools.clear();
    const selected = pi.getFlag(McpToolsFlag);
    if (typeof selected === "string") {
      for (const name of selected.split(",")) mcpTools.add(name.trim());
    }
    showMode(ctx);
  });

  // The engine announces itself at session start and again before the first turn.
  pi.events.on(EngineReady, (data) => {
    const sessionId = (data as { sessionId?: string | null } | undefined)?.sessionId;
    if (detach || !sessionId) return;
    try {
      detach = engineService(sessionId)?.registerAuthorizer(ReviewerName, async (details) => {
        try {
          return review(details, mode, cwd, pi, mcpTools);
        } catch {
          // In doubt, the user decides.
          return { kind: "defer" };
        }
      });
    } catch {
      // Not attached: every ask goes to the user, which is manual mode.
      detach = undefined;
    }
  });

  pi.on("session_shutdown", () => {
    detach?.();
    detach = undefined;
  });

  pi.registerCommand(FlagName, {
    description: `Show or set the permission mode (${Modes.join(" | ")})`,
    handler: async (args, ctx) => {
      const requested = args.trim();
      if (requested !== "" && !isMode(requested)) {
        ctx.ui.notify(`Unknown mode "${requested}". Use: ${Modes.join(", ")}`, "error");
        return;
      }
      if (isMode(requested)) mode = requested;
      showMode(ctx);
      if (detach) {
        ctx.ui.notify(`perm: ${mode}`, "info");
      } else {
        ctx.ui.notify(`perm: ${mode}, but not attached to the engine: every ask goes to you`, "warning");
      }
    },
  });
}
