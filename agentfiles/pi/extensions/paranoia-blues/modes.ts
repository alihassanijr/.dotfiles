// Permission modes for pi, on top of the @gotgenes/pi-permission-system engine.
//
// The engine answers every tool call with allow, ask or deny from its rulebook
// (~/.pi/agent/extensions/pi-permission-system/config.json). It has no modes. This module
// registers as a reviewer in the engine's authorizer chain (the rulebook names it under
// `authorizerChain`): the engine hands it each "ask", and it says yes or passes the ask on to
// the user, by the session's mode.
//
//   manual     every ask goes to the user. The trusted memory writer owns its combined review.
//   auto-edit  edit and write inside the project run; everything else goes to the user.
//   auto-run   auto-edit, web lookups, selected MCP server tools, and plain catch-all shell units.
//              A command a named rule asked about (`git *`, ...) still goes to the user.
//
// All modes reuse a scratch directory grant for the matching file tool's blanket ask.
//
// Set with `pi --perm <mode>` or `/perm <mode>`, or cycled with Shift+Tab; default manual. Per
// session, in memory.
// Deny rules never reach a reviewer, and the engine does not take a reviewer's yes for an ask
// about a protected path or a path outside the project. If this module is not attached, every
// ask goes to the user.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  type ExtensionAPI, type ExtensionContext, getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { isScratchFile } from "../../shared/scratch.ts";
import type { Mode, Policy, PolicyRequest } from "../memory/approval.ts";

// The slice of the engine's types used here (its dist/public.d.ts, version 51.1.0).
interface AskingUnit {
  command: string;
  matchedPattern?: string;
  floor?: string;
}

interface AskDetails {
  toolName?: string;
  origin?: { layer: string; scope?: string };
  agentName?: string | null;
  payload?: { request: { matchedPattern: string | null } };
  forwarding?: unknown;
  ruleFloor?: string;
  path?: string;
  target?: string;
  accessIntent?: {
    surface: string;
    boundaryValue?: string | null;
    matchValues?: string[];
    askingUnits?: AskingUnit[];
  };
}

type Verdict =
  | { kind: "allow" }
  | { kind: "defer" }
  | { kind: "allow_units"; units: readonly string[] };

interface PermissionQuery {
  checkPermission(surface: string, value: string, agent?: string):
    ReturnType<Policy["checkPermission"]> & { source?: string };
}

interface EngineService extends PermissionQuery {
  registerAuthorizer(
    name: string,
    authorize: (details: AskDetails, query: PermissionQuery) => Promise<Verdict>,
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

// The engine still decides the path and external-directory gates. Only answer the separate
// edit/write question after the user granted scratch writes for this session.
function isGrantedScratchEdit(details: AskDetails, query: PermissionQuery, pi: ExtensionAPI,
  cwd: string, sessionId: string): boolean {
  const name = details.toolName;
  const target = details.accessIntent?.boundaryValue;
  if (!target || !name || !EditSurfaces.has(name) || details.accessIntent?.surface !== name ||
      details.forwarding || details.ruleFloor || details.origin?.layer !== "config" ||
      details.origin.scope !== "global" || details.payload?.request.matchedPattern !== CatchAll) {
    return false;
  }
  const agent = details.agentName ?? undefined;
  const grant = query.checkPermission("external_directory_write", target, agent);
  if (grant.source !== "session" || grant.state !== "allow" || grant.ruleFloor) return false;
  const origin = pi.getAllTools().find((tool) => tool.name === name)?.sourceInfo;
  return origin?.source === "builtin" && origin.path === `builtin:${name}` &&
    isScratchFile(getAgentDir(), cwd, sessionId, target);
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
  if (!tool) return false;
  const { source, scope, path: sourcePath } = tool.sourceInfo;
  if (web) return scope === "user" && source === "npm:@kvidzibo/pi-web-access@0.3.0";
  // Only an explicitly named, direct server tool from Pi's built-in MCP extension qualifies.
  // Never grant discovery, resource helpers or a third-party tool posing as a server tool.
  const namespace = tool.namespace?.name;
  return source === "builtin" && sourcePath === "builtin:mcp" && tool.exposure === "direct" &&
    namespace !== undefined && namespace.startsWith("mcp__") && name.startsWith(`${namespace}__`);
}

// Only delegate the catch-all dispatch question, never file-tool or external-path asks.
// A project tool with the same name must not inherit this exception.
function isMemoryDispatch(details: AskDetails, pi: ExtensionAPI): boolean {
  if (details.toolName !== "save_memory" || details.accessIntent?.surface !== "save_memory" ||
      details.origin?.layer !== "default" || details.ruleFloor || details.forwarding) return false;
  const tool = pi.getAllTools().find((entry) => entry.name === "save_memory");
  if (tool?.sourceInfo.scope !== "user" || tool.exposure !== "model-only" || tool.reachesTools) {
    return false;
  }
  const expected = path.join(getAgentDir(), "extensions", "memory", "index.ts");
  return fs.realpathSync(tool.sourceInfo.path) === fs.realpathSync(expected);
}

function review(
  details: AskDetails,
  query: PermissionQuery,
  mode: Mode,
  cwd: string,
  sessionId: string,
  pi: ExtensionAPI,
  mcpTools: ReadonlySet<string>,
): Verdict {
  if (isMemoryDispatch(details, pi)) return { kind: "allow" };
  if (mode !== "manual" && isProjectEdit(details, cwd)) return { kind: "allow" };
  if (isGrantedScratchEdit(details, query, pi, cwd, sessionId)) return { kind: "allow" };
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
  let activeSession: string | undefined;
  let memoryAgent: string | null | undefined;

  // Use the same principal as the engine's save_memory gate, including per-agent denies.
  // Reset before preflight so a missing decision cannot reuse a previous call's principal.
  pi.on("tool_execution_start", ({ toolName }) => {
    if (toolName === "save_memory") memoryAgent = undefined;
  });
  pi.events.on("permissions:decision", (data) => {
    const event = data as {
      surface?: string; result?: string; agentName?: string | null; forwarding?: unknown;
    };
    if (event.surface === "save_memory" && !event.forwarding) {
      memoryAgent = event.result === "allow" ? event.agentName : undefined;
    }
  });
  pi.events.on("memory:policy", (data) => {
    const request = data as PolicyRequest;
    if (!activeSession || request.sessionId !== activeSession || memoryAgent === undefined) return;
    const engine = engineService(activeSession);
    if (!engine || !detach) return;
    const agent = memoryAgent ?? undefined;
    request.policy = {
      mode,
      checkPermission: (surface, file) => engine.checkPermission(surface, file, agent),
    };
  });

  const showMode = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI) return;
    // The footer owns the block and the transition into the next visible segment.
    ctx.ui.setStatus(FlagName, mode.toUpperCase());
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
    activeSession = ctx.sessionManager.getSessionId();
    memoryAgent = undefined;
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
      detach = engineService(sessionId)?.registerAuthorizer(ReviewerName, async (details, query) => {
        try {
          return review(details, query, mode, cwd, sessionId, pi, mcpTools);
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
    activeSession = undefined;
    memoryAgent = undefined;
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
