import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const OriginalRule = "- Be concise in your responses";
export const RevisedRule =
  "- Be concise as appropriate. Give neither too much nor too little detail.\n" +
  "- Never sacrifice accuracy, completeness or necessary context for brevity.";
export const OriginalHint = "a skill's file when the task matches its description.";
export const RevisedHint =
  "a skill's file only if the user explicitly requested or approved it for this task. " +
  "A matching description is not permission. Otherwise ask and wait before reading it.";

interface RequestItem {
  type?: string;
  role?: string;
  content?: unknown;
  reasoning?: { effort?: string };
}

export interface RequestBody {
  model?: string;
  reasoning?: { effort?: string };
  text?: Record<string, unknown>;
  input?: RequestItem[];
}

export interface StreamEvent {
  type: string;
  code?: string;
  error?: { code?: string };
  response?: {
    model?: string;
    error?: { code?: string };
    usage?: { output_tokens_details?: { reasoning_tokens?: number } };
  };
}

export interface Observation {
  run: number;
  time: string;
  provider: string;
  requested: string;
  effort: string;
  verbosity: string;
  rules: string;
  skills: string;
  astraHash?: string;
  http: number[];
  buffering?: string;
  fasterModel?: string;
  startedAs?: string;
  finishedAs?: string;
  mismatchedModel?: string;
  reasoningTokens?: number;
  outcome: string;
  errorCode?: string;
}

// Never retain a raw server message or render terminal escapes from the provider.
export function identifier(value: unknown): string | undefined {
  return typeof value === "string" && /^[\w.:/-]{1,128}$/.test(value) ? value : undefined;
}

function wording(section: string | undefined, original: string, revised: string): string {
  if (!section) return "not observed";
  if (section.includes(original)) return section.includes(revised) ? "both versions" : "original";
  return section.includes(revised) ? "revised" : "neither version";
}

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function observeRequest(run: number, provider: string, request: RequestBody): Observation {
  let effort = request.reasoning?.effort;
  const sections = new Map<string, string>();
  // Pi v1.10 renders whole sections in the leading message and named updates afterwards.
  // Consume entire sections so an example inside project context isn't a second rules section.
  const changes = /^<([\w-]+)>\n([\s\S]*?)\n<\/\1>$|^Removed system prompt section "([\w-]+)"\.$/gm;
  for (const item of request.input ?? []) {
    if (item.type === "configuration_update" && item.reasoning?.effort !== undefined) {
      effort = item.reasoning.effort;
    }
    if (item.role !== "developer" && item.role !== "system") continue;
    if (typeof item.content !== "string") continue;
    for (const [, name, body, removed] of item.content.matchAll(changes)) {
      if (removed) sections.delete(removed);
      else sections.set(name, body);
    }
  }

  const astra = sections.get("astra-comical_skill");
  return {
    run, provider, time: new Date().toISOString().slice(11, 19),
    requested: identifier(request.model) ?? "unknown",
    effort: identifier(effort) ?? "unknown",
    verbosity: identifier(request.text?.verbosity) ?? "unknown",
    rules: wording(sections.get("rules"), OriginalRule, RevisedRule),
    skills: wording(sections.get("skills"), OriginalHint, RevisedHint),
    astraHash: astra ? digest(astra) : undefined,
    http: [], outcome: "pending",
  };
}

// Only read the reference on /therapy-status. three-level-memory trims the file on load.
export function referenceHash(): string | undefined {
  try {
    const file = new URL("../../skills/astra-comical/SKILL.md", import.meta.url);
    return digest(readFileSync(file, "utf8").trim());
  } catch {
    return undefined;
  }
}

export function observeStream(request: Observation, event: StreamEvent): boolean {
  const { type, response } = event;
  switch (type) {
    case "response.created":
      request.startedAs = identifier(response?.model);
      request.outcome = "streaming";
      return true;
    case "response.completed":
    case "response.done":
    case "response.incomplete":
    case "response.failed":
    case "error": {
      request.finishedAs = identifier(response?.model);
      request.outcome = type.replace("response.", "");
      request.errorCode = identifier(response?.error?.code ?? event.error?.code ?? event.code);
      const tokens = response?.usage?.output_tokens_details?.reasoning_tokens;
      if (typeof tokens === "number") request.reasoningTokens = tokens;
      return true;
    }
    default:
      return false;
  }
}

export function summary(request: Observation): string {
  const reported = request.finishedAs ?? request.startedAs ?? "?";
  const http = request.http.join("/") || "?";
  return `${request.time}  ${request.provider}  ${request.requested} -> ${reported}  ` +
    `${request.effort}/${request.verbosity}  ${request.reasoningTokens ?? "?"}  ` +
    `${http}  ${request.buffering ?? "?"}  ${request.errorCode ?? request.outcome}`;
}

export function details(request: Observation, reference: string | undefined): string {
  let astra = "not observed";
  if (request.astraHash) {
    if (!reference) astra = "present; SKILL.md unreadable";
    else astra = request.astraHash === reference ? "matches SKILL.md" : "differs from SKILL.md";
  }
  return [
    `${request.time} UTC  ${request.provider}  ${request.outcome}` +
      (request.errorCode ? ` (${request.errorCode})` : ""),
    `Requested: ${request.requested}  effort: ${request.effort}  verbosity: ${request.verbosity}`,
    `Reported: start ${request.startedAs ?? "unknown"}, end ${request.finishedAs ?? "unknown"}`,
    `Reasoning tokens: ${request.reasoningTokens ?? "unknown"}`,
    `HTTP: ${request.http.join(" -> ") || "not observed"}; buffering: ${request.buffering ?? "unknown"}; ` +
      `faster model: ${request.fasterModel ?? "unknown"}`,
    `Concision: ${request.rules}; skill permission: ${request.skills}; AstraComical: ${astra}`,
  ].join("\n");
}
