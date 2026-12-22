import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  details, identifier, type Observation, observeRequest, observeStream, OriginalHint,
  referenceHash, type RequestBody, RevisedHint, RevisedRule, type StreamEvent, summary,
} from "./diagnostics.ts";

const HistoryLimit = 20;

function isOpenAI(provider: string | undefined): boolean {
  return provider === "openai" || provider === "openai-codex";
}

export default function gptTherapy(pi: ExtensionAPI): void {
  const config = new URL("./config.json", import.meta.url);
  const { openaiVerbosity } = JSON.parse(readFileSync(config, "utf8"));
  if (!["low", "medium", "high"].includes(openaiVerbosity)) {
    throw new Error(`${config.pathname}: openaiVerbosity must be low, medium or high`);
  }

  const history: Observation[] = [];
  let active: Observation | undefined;
  let run = 0;
  let runRequests = 0;

  function publish() {
    pi.events.emit("montifier:therapy", active && { ...active, http: [...active.http] });
  }

  // A single prompt can make several model requests, including follow-ups after tools.
  pi.on("before_agent_start", () => {
    run++;
    runRequests = 0;
  });
  pi.on("model_select", () => {
    active = undefined;
    publish();
  });
  pi.on("session_shutdown", () => {
    active = undefined;
    history.length = 0;
    publish();
  });

  // Pi renders the built-in rules and skills after before_agent_start. Edit just those
  // sections on the outgoing request, including patches, without changing saved history.
  pi.on("context_with_system", ({ messages }, ctx) => {
    if (!isOpenAI(ctx.model?.provider)) return;

    const updated = messages.map((message) => {
      if (message.role !== "system" || !message.sections) return message;
      const sections = { ...message.sections };

      if (sections.rules) {
        sections.rules = sections.rules.replace(/^- Be concise in your responses$/m, RevisedRule);
      }

      // The reader can be read, bash or indirect. All three hints share this suffix.
      if (sections.skills) {
        sections.skills = sections.skills.replace(OriginalHint, RevisedHint);
      }
      return { ...message, sections };
    });
    return { messages: updated };
  });

  pi.on("before_provider_request", ({ payload }, { model }) => {
    if (!model || !isOpenAI(model.provider)) return;
    if (model.api !== "openai-responses" && model.api !== "openai-codex-responses") return;

    const request = payload as RequestBody;
    const outgoing = { ...request, text: { ...request.text, verbosity: openaiVerbosity } };
    active = observeRequest(run, model.provider, outgoing);
    runRequests++;
    history.push(active);
    if (history.length > HistoryLimit) history.shift();
    publish();
    return outgoing;
  });

  pi.on("after_provider_response", ({ status, headers }) => {
    if (!active) return;
    // One payload may have multiple HTTP attempts. Header values describe the last one.
    active.http.push(status);
    const missing = Object.keys(headers).length ? "absent" : "unknown";
    active.buffering = identifier(headers["x-codex-safety-buffering-enabled"] ?? missing);
    active.fasterModel = identifier(headers["x-codex-safety-buffering-faster-model"] ?? missing);
    publish();
  });

  pi.on("provider_stream_event", ({ data, provider }) => {
    if (!active || active.provider !== provider) return;
    const event = data as StreamEvent;
    if (!observeStream(active, event)) return;

    // Keep the first mismatch even if the closing event reports the requested ID.
    const reported = event.type === "response.created" ? active.startedAs : active.finishedAs;
    if (!active.mismatchedModel && reported && reported !== "unknown" &&
        active.requested !== "unknown" && reported !== active.requested) {
      active.mismatchedModel = reported;
      postReport("**Warning: OpenAI model ID mismatch**", [
        `${active.time} UTC  ${active.provider}  ${event.type}`,
        `Requested: ${active.requested}`,
        `Reported:  ${reported}`,
      ].join("\n"));
    }
    publish();
  });

  pi.on("message_end", ({ message }) => {
    if (!active || message.role !== "assistant") return;
    if (message.stopReason === "error" || message.stopReason === "aborted") {
      active.outcome = message.stopReason;
      if (!active.errorCode && /at capacity|server_is_overloaded/i.test(message.errorMessage ?? "")) {
        active.errorCode = "capacity notice";
      }
    } else if (active.outcome === "pending" || active.outcome === "streaming") {
      active.outcome = "stream end not observed";
    }
    publish();
    active = undefined;
  });

  // Pi shows customType in the TUI but sends only content to the model. Keep the command
  // or warning with its report, without starting another request or steering an active one.
  function postReport(heading: string, report: string): void {
    pi.sendMessage({
      customType: "montifier-gpt-therapy",
      content: [heading, "", "```text", report, "```"].join("\n"),
      display: true,
    }, { triggerTurn: false });
  }

  pi.registerCommand("therapy-status", {
    description: "Inspect OpenAI requests and responses for the latest prompt",
    handler: async () => {
      const latest = history.filter((request) => request.run === run);
      if (!latest.length) {
        return postReport("/therapy-status", "No OpenAI requests observed for this prompt.");
      }
      const reference = latest.some((request) => request.astraHash) ? referenceHash() : undefined;
      const heading = `Latest prompt: last ${latest.length} of ${runRequests} requests`;
      const reports = latest.map((request) => details(request, reference));
      postReport("/therapy-status", [heading, ...reports].join("\n\n"));
    },
  });

  pi.registerCommand("therapy-history", {
    description: `Show the last ${HistoryLimit} OpenAI requests in this session`,
    handler: async () => {
      if (!history.length) {
        return postReport("/therapy-history", "No OpenAI requests observed since startup or reload.");
      }
      const heading = "UTC  Provider  Requested -> Reported  Effort/Verbosity  Reasoning tokens  " +
        "HTTP  Buffering  Result  (? = not observed)";
      postReport("/therapy-history", [heading, ...history.map(summary)].join("\n"));
    },
  });
}
