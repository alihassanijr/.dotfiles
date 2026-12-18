// Permission modes for pi, on top of the @gotgenes/pi-permission-system engine.
//
// The engine answers every tool call with allow, ask or deny from its rulebook
// (~/.pi/agent/extensions/pi-permission-system/config.json). It has no modes. This module
// registers as a reviewer in the engine's authorizer chain (the rulebook names it under
// `authorizerChain`): the engine hands it each "ask", and it says yes or passes the ask on to
// the user, by the session's mode.
//
//   manual     every ask goes to the user.
//   auto-edit  edit and write inside the project run, except under a dot-directory of home
//              (a dotfiles repo, Pi's own files) and files that run code or set policy
//              (.git, .pi, .envrc, .vscode); everything else goes to the user.
//   auto-run   auto-edit, web lookups, selected MCP server tools, and plain catch-all shell units.
//              A command a named rule asked about (`git *`, ...) still goes to the user.
//
// Set with `pi --perm <mode>` or `/perm <mode>`, or cycled with Shift+Tab; default manual. Per
// session, in memory.
// Deny rules never reach a reviewer, and the engine does not take a reviewer's yes for an ask
// about a protected path or a path outside the project. If this module is not attached, every
// ask goes to the user.

import * as fs from "node:fs";
import * as path from "node:path";
import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { expandHome } from "../../shared/paths.ts";

type Mode = "manual" | "auto-edit" | "auto-run";

// The slice of the engine's types used here (its dist/public.d.ts, version 53.0.0).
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
  checkPermission(surface: string, value: string, agent?: string): {
    state: "allow" | "ask" | "deny";
    matchedPattern?: string;
    ruleFloor?: string;
    source?: string;
  };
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
// Inside a project, files and directories that run code later or set policy: git hooks and
// config, project-local Pi extensions and permission rules, direnv, editor tasks. An edit with
// one of these names anywhere in its path always goes to the user.
const SensitiveNames = new Set([".git", ".pi", ".envrc", ".vscode"]);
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
  const home = resolveTarget(cwd, "~");
  // A project at HOME or above would make every dotfile "inside": then nothing counts as inside.
  if (isInside(home, projectRoot)) return false;
  const target = resolveTarget(cwd, rawPath);
  // An edit under a dot-directory of home always goes to the user, even inside the project.
  const fromHome = path.relative(home, target);
  if (isInside(target, home) && fromHome.split(path.sep)[0]?.startsWith(".")) return false;
  if (!isInside(target, projectRoot)) return false;
  const parts = path.relative(projectRoot, target).split(path.sep);
  return !parts.some((part) => SensitiveNames.has(part));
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

function review(
  details: AskDetails,
  mode: Mode,
  cwd: string,
  pi: ExtensionAPI,
  mcpTools: ReadonlySet<string>,
): Verdict {
  // TODO(subagents): a forwarded ask comes from a subagent with its own working directory, but
  // isProjectEdit and the shell check below judge it against this session's. Defer every
  // forwarded ask before installing a subagent extension; Pi has none built in.
  if (mode !== "manual" && isProjectEdit(details, cwd)) return { kind: "allow" };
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
  // Redraws the footer block once the engine has taken the reviewer.
  let refresh: (() => void) | undefined;

  const showMode = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI) return;
    // The footer owns the block and the transition into the next visible segment. Without the
    // engine's chain an automatic mode does nothing and every ask goes to the user: say so.
    const label = mode.toUpperCase();
    ctx.ui.setStatus(FlagName, detach || mode === "manual" ? label : `${label} (OFF)`);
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
    refresh = () => showMode(ctx);
    mcpTools.clear();
    const selected = pi.getFlag(McpToolsFlag);
    if (typeof selected === "string") {
      for (const name of selected.split(",")) mcpTools.add(name.trim());
    }
    showMode(ctx);
  });

  // The engine announces itself at session start and again before the first turn.
  // TODO(subagents): every session in the process announces itself here, an in-process
  // subagent's too. Attach only when sessionId is this session's, as permission-focus does.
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
    refresh?.();
  });

  pi.on("session_shutdown", () => {
    detach?.();
    detach = undefined;
    refresh = undefined;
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
