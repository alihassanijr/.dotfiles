import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { workspaceScratch } from "../../shared/scratch.ts";
import { relocateOutput } from "./output.ts";

export default function scratch(pi: ExtensionAPI): void {
  let directory: string | undefined;
  pi.on("session_start", (_event, ctx) => {
    directory = undefined;
    try {
      directory = workspaceScratch(getAgentDir(), ctx.cwd, ctx.sessionManager.getSessionId(), true);
    } catch (error) {
      if (ctx.hasUI) ctx.ui.notify(`Scratch unavailable: ${String(error)}`, "warning");
    }
  });
  pi.on("session_shutdown", () => { directory = undefined; });

  pi.on("before_agent_start", (event) => {
    if (!directory) return;
    event.systemPromptOptions.sections.scratch =
      `Use ${directory} for temporary work in this session. Use ordinary file tools. ` +
      "Do not access other scratch directories without permission.";
  });

  pi.on("tool_result", async (event, ctx) => {
    if (!directory || !event.details || typeof event.details !== "object" ||
        !("fullOutputPath" in event.details)) return;
    const tool = pi.getAllTools().find((entry) => entry.name === event.toolName);
    if (!tool) return;
    try {
      const sessionId = ctx.sessionManager.getSessionId();
      if (directory !== workspaceScratch(getAgentDir(), ctx.cwd, sessionId)) return;
      return await relocateOutput(event, tool.sourceInfo, directory, ctx.signal);
    } catch (error) {
      // A failed transfer must not replace the original tool result or its recovery path.
      if (ctx.hasUI && !ctx.signal?.aborted) {
        ctx.ui.notify(`Could not move tool output to scratch: ${String(error)}`, "warning");
      }
    }
  });
}
