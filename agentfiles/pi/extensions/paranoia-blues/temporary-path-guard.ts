// Pi 1.11.0 changed core/tools/path-utils.ts. @gotgenes/pi-permission-system 53.0.0 and
// 56.0.0 still check the old spelling in src/path/native-tool-target.ts. Remove this module,
// its registration and its tests once the engine checks the same targets as Pi (see AGENTS.md).
import { resolve } from "node:path";
import type { ExtensionAPI, ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import { expandHome } from "../../shared/paths.ts";

const FileTools = new Set(["read", "edit", "write", "grep", "find", "ls"]);
const UnicodeSpaces = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/;

// Pi can try a curly apostrophe, a narrow space before AM/PM, or decomposed Unicode.
function hasVariants(file: string): boolean {
  return /'| (?:AM|PM)\./i.test(file) || file.normalize("NFD") !== file;
}

function pathProblem(tool: string, file: unknown, cwd: string): string | undefined {
  if (typeof file !== "string") return;
  if (file !== file.trim()) return "leading or trailing whitespace";
  if (file.startsWith("@")) return "leading @";
  if (file.startsWith("file://")) return "file URL";
  if (UnicodeSpaces.test(file)) return "Unicode space";
  if (tool === "write") return; // Writes never try alternate spellings.

  // Pi varies the argument. The engine varies only read paths, after expanding ~ and cwd.
  if (hasVariants(file)) return "alternate path spellings";
  if (tool === "read" && hasVariants(resolve(cwd, expandHome(file)))) {
    return "alternate spellings in the expanded path";
  }
}

export function fileToolVeto(toolName: string, input: object, cwd: string):
  ToolCallEventResult | undefined {
  if (!FileTools.has(toolName) || !("path" in input)) return;
  const problem = pathProblem(toolName, input.path, cwd);
  if (!problem) return;
  return {
    block: true,
    reason: `paranoia-blues: blocked ${toolName} (${problem}): ` +
      "Pi and the permission engine may target different files.",
  };
}

export function registerTemporaryPathGuard(pi: ExtensionAPI, piVersion: string): void {
  if (piVersion === "1.10.0") return; // The pre-upgrade pin still uses the old resolver.

  pi.on("tool_call", ({ toolName, input }, ctx) => fileToolVeto(toolName, input, ctx.cwd));

  // Pi's edit renderer starts a disk read before tool_call. Keep the native header but
  // withhold the argsComplete signal that starts computeEditsDiff, including on replay.
  pi.registerToolRenderer((toolName, next) => {
    const native = next();
    if (toolName !== "edit" || !native?.renderCall) return native;
    const renderCall = native.renderCall;
    return {
      ...native,
      renderCall(args, theme, context) {
        const file = typeof args?.path === "string" ? args.path : args?.file_path;
        if (context.argsComplete && pathProblem(toolName, file, context.cwd)) {
          return renderCall(args, theme, { ...context, argsComplete: false });
        }
        return renderCall(args, theme, context);
      },
    };
  });
}
