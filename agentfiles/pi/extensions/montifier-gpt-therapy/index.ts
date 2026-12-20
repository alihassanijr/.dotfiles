import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function isOpenAI(provider: string | undefined): boolean {
  return provider === "openai" || provider === "openai-codex";
}

export default function gptTherapy(pi: ExtensionAPI): void {
  const config = new URL("./config.json", import.meta.url);
  const { openaiVerbosity } = JSON.parse(readFileSync(config, "utf8"));
  if (!["low", "medium", "high"].includes(openaiVerbosity)) {
    throw new Error(`${config.pathname}: openaiVerbosity must be low, medium or high`);
  }

  // Pi renders the built-in rules and skills after before_agent_start. Edit just those
  // sections on the outgoing request, including patches, without changing saved history.
  pi.on("context_with_system", ({ messages }, ctx) => {
    if (!isOpenAI(ctx.model?.provider)) return;

    const updated = messages.map((message) => {
      if (message.role !== "system" || !message.sections) return message;
      const sections = { ...message.sections };

      if (sections.rules) {
        sections.rules = sections.rules.replace(
          /^- Be concise in your responses$/m,
          "- Be concise as appropriate. Give neither too much nor too little detail.\n" +
          "- Never sacrifice accuracy, completeness or necessary context for brevity.",
        );
      }

      // The reader can be read, bash or indirect. All three hints share this suffix.
      if (sections.skills) {
        sections.skills = sections.skills.replace(
          "a skill's file when the task matches its description.",
          "a skill's file only if the user explicitly requested or approved it for this task. " +
          "A matching description is not permission. Otherwise ask and wait before reading it.",
        );
      }
      return { ...message, sections };
    });
    return { messages: updated };
  });

  pi.on("before_provider_request", ({ payload }, { model }) => {
    if (!model || !isOpenAI(model.provider)) return;
    if (model.api !== "openai-responses" && model.api !== "openai-codex-responses") return;

    const request = payload as { text?: Record<string, unknown> };
    return { ...request, text: { ...request.text, verbosity: openaiVerbosity } };
  });
}
