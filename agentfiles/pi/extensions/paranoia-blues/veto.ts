// Veto: blocks tool calls on its own. Runs on every tool call and needs nothing from the
// permission engine, so no engine update can break it.
//
// 1. No engine, no tools. When the permission engine is not loaded in this session, every tool
//    call is blocked: without it nothing would ask.
// 2. A shell command matching a rule below is blocked in every mode. These are the checks of the
//    Claude guard (agentfiles/claude/hooks/guard.py) that the engine's wildcards cannot express.
//    Commands the user types with `!` are not checked.

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { engineService } from "./modes.ts";

interface VetoRule {
  reason: string;
  matches: (command: string) => boolean;
}

const EngineMissing =
  "paranoia-blues: the permission engine (@gotgenes/pi-permission-system) is not loaded, " +
  "so no tool call runs. Check pi's startup messages; it installs through npm.";

// A variable whose name looks like a secret, code that reads the environment, or a change to
// shell history settings.
const SecretVariable = new RegExp(
  [
    "\\$\\{?!?[A-Za-z_]*(KEY|TOKEN|SECRET|PASS|CRED|AUTH|PRIVATE|ACCESS|SESSION|COOKIE|CERT|SIGN)",
    "\\benviron\\b",
    "\\bgetenv\\b",
    "HIST(FILE|SIZE|CONTROL|IGNORE|FILESIZE|APPEND|VERIFY|REEDIT)",
    "SAVEHIST",
  ].join("|"),
  "i",
);

const ReverseShell = new RegExp(
  [
    "/dev/(tcp|udp)/",
    "\\b(nc|ncat|netcat)\\b[^|;&]*\\s(-[a-zA-Z]*[ce]\\b|--(sh-)?exec)",
    "\\bsocat\\b.*\\bexec:",
    "\\bbash\\s+-i\\b",
  ].join("|"),
  "i",
);

const PipeToInterpreter = /\|\s*(sudo\s+)?((ba|z|da|k)?sh|fish|python[\d.]*|perl|ruby|node)\b/;
const NetworkSubstitution = /<\(\s*(curl|wget)\b/;
const NetworkTool =
  /\b(curl|wget|nc|ncat|netcat|socat|scp|sftp|rsync|ssh|ftp|telnet|base64|xxd|openssl)\b/;

const Destructive = new RegExp(
  [
    "--no-preserve-root",
    "\\bmkfs\\b",
    "\\bdd\\b.*\\bof=/dev/",
    ":\\(\\)\\s*\\{.*:\\|:",
    // named fork bomb: f(){ ... f|f& }
    "(\\w+)\\s*\\(\\)\\s*\\{[^}]{0,200}\\b\\1\\s*\\|\\s*\\1\\s*&",
    ">\\s*/dev/(sd|nvme|disk|hd|mmcblk)",
    "\\bchmod\\b.*\\b777\\b.*\\s/(\\s|$)",
  ].join("|"),
);

const VetoRules: readonly VetoRule[] = [
  { reason: "destructive pattern", matches: (command) => Destructive.test(command) },
  { reason: "reverse shell pattern", matches: (command) => ReverseShell.test(command) },
  {
    reason: "remote content piped to an interpreter",
    matches: (command) =>
      (PipeToInterpreter.test(command) || NetworkSubstitution.test(command)) &&
      NetworkTool.test(command),
  },
  {
    reason: "secret-looking variable, environment access, or history setting",
    matches: (command) => SecretVariable.test(command),
  },
];

// A backslash-newline continues a line (r\<nl>m is rm); a bare newline separates commands.
function normalize(command: string): string {
  return command.replace(/\\\n/g, "").replace(/\n/g, " ; ");
}

/** Registers the veto on every tool call. */
export function registerVeto(pi: ExtensionAPI): void {
  let warned = false;

  // Runs after every extension's session_start, so the engine has published by now if it
  // is loaded at all.
  pi.on("before_agent_start", (_event, ctx) => {
    if (warned || engineService(ctx.sessionManager.getSessionId())) return;
    warned = true;
    if (ctx.hasUI) ctx.ui.notify(EngineMissing, "error");
  });

  pi.on("tool_call", (event, ctx) => {
    if (!engineService(ctx.sessionManager.getSessionId())) {
      return { block: true, reason: EngineMissing };
    }
    if (event.toolName !== "bash") return undefined;

    const input = event.input as Record<string, unknown>;
    const command = normalize(typeof input.command === "string" ? input.command : "");
    for (const rule of VetoRules) {
      if (rule.matches(command)) {
        return { block: true, reason: `paranoia-blues: blocked, ${rule.reason}` };
      }
    }
    return undefined;
  });
}
