import { constants, type Stats } from "node:fs";
import { lstat, open, realpath, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import type {
  SourceInfo, ToolResultEvent, ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";

type Result = Pick<ToolResultEvent, "toolName" | "content" | "details" | "structuredContent">;
type Origin = Pick<SourceInfo, "source" | "path">;

async function sameFile(file: string, expected: Stats): Promise<boolean> {
  const current = await lstat(file);
  return current.isFile() && current.dev === expected.dev && current.ino === expected.ino &&
    current.nlink === 1;
}

// The OS temp directory and home may be on different filesystems. Copy from an open descriptor,
// never replace an existing file, and retire only the original after verifying the copy.
async function transfer(source: string, directory: string, target: string, signal?: AbortSignal) {
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await input.stat();
    if (!before.isFile() || before.uid !== process.getuid?.() || before.nlink !== 1 ||
        (before.mode & 0o077) !== 0 || !before.size) return false;
    if (await realpath(directory) !== directory) return false;
    const output = await open(target, "wx", 0o600);
    let created: Stats | undefined;
    try {
      created = await output.stat();
      const buffer = Buffer.alloc(64 * 1024);
      let offset = 0;
      while (offset < before.size) {
        signal?.throwIfAborted();
        const length = Math.min(before.size - offset, buffer.length);
        const { bytesRead } = await input.read(buffer, 0, length, offset);
        if (!bytesRead) throw new Error("Incomplete scratch read");
        const { bytesWritten } = await output.write(buffer, 0, bytesRead, offset);
        if (bytesWritten !== bytesRead) throw new Error("Incomplete scratch write");
        offset += bytesWritten;
      }
      signal?.throwIfAborted();
      const after = await input.stat();
      if (before.size !== after.size || before.ctimeMs !== after.ctimeMs ||
          (await output.stat()).size !== before.size || !(await sameFile(target, created)) ||
          await realpath(target) !== target) {
        throw new Error("Output changed during scratch copy");
      }
    } catch (error) {
      if (created && await sameFile(target, created)) await unlink(target);
      throw error;
    } finally {
      await output.close();
    }
    if (await sameFile(source, before)) await unlink(source);
    return true;
  } finally {
    await input.close();
  }
}

// Pi 1.10 supplies fullOutputPath for truncated text. Never infer a file from tool output,
// including binary resource labels or a server's structured payload.
export async function relocateOutput(event: Result, origin: Origin, directory: string,
  signal?: AbortSignal, temporary = tmpdir()): Promise<ToolResultEventResult | undefined> {
  if (origin.source !== "builtin" || !isAbsolute(temporary)) return;
  const bash = origin.path === "builtin:bash" && event.toolName === "bash";
  if (!bash && origin.path !== "builtin:mcp") return;
  const { details, structuredContent } = event;
  if (!details || typeof details !== "object" || !("fullOutputPath" in details)) return;
  const source = details.fullOutputPath;
  if (typeof source !== "string") return;
  const name = basename(source);
  const pattern = bash ? /^pi-bash-[a-f0-9]{16}\.log$/ : /^pi-mcp-[a-f0-9]{16}\.txt$/;
  if (!pattern.test(name) || source !== join(temporary, name)) return;

  const first = event.content[0];
  if (first?.type !== "text") return;
  const marker = bash ? `Full output: ${source}]` :
    `[Full output: ${source} (read it with offset/limit)]`;
  const start = first.text.lastIndexOf(marker);
  if (start < 0) return;
  const target = join(directory, name);
  const text = first.text.slice(0, start) + marker.replace(source, () => target) +
    first.text.slice(start + marker.length);
  const patch = {
    content: [{ ...first, text }, ...event.content.slice(1)],
    details: { ...details, fullOutputPath: target },
    // Replacing content without this field would discard Pi's structured result.
    structuredContent: bash && structuredContent && typeof structuredContent === "object" &&
      !Array.isArray(structuredContent) && "full_output_path" in structuredContent &&
      structuredContent.full_output_path === source
      ? { ...structuredContent, full_output_path: target } : structuredContent,
  };
  if (await transfer(source, directory, target, signal)) return patch;
}
