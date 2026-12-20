// What three-level-memory loaded, one line per scope, as /refresh-memory, /memory and Montifier's
// report print it: the scope in its color, the folder, then its status.
import { homedir } from "node:os";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { extensionColor } from "./theme.ts";

export interface InlineNote {
  title: string;
  bytes: number;
}

export interface MemoryReport {
  loadDetails: readonly string[];
  projects: readonly string[];
  pins: readonly string[];
  notes: readonly InlineNote[];
  refreshedAt?: number;
  skills: readonly string[];
}

// The header, /info and the side panel read the same snapshot from three-level-memory.
export const MemorySlot = Symbol.for("three-level-memory.report");

export function memoryReport(): MemoryReport | undefined {
  const read = (globalThis as Record<symbol, unknown>)[MemorySlot];
  return typeof read === "function" ? read() as MemoryReport : undefined;
}

export function tilde(file: string): string {
  const home = homedir();
  return file === home ? "~" : file.startsWith(home + "/") ? `~${file.slice(home.length)}` : file;
}

const Fallbacks = { GLOBAL: "accent", PROJECT: "success", PATH: "warning" } as const;

// `details` are the memory extension's status lines: `<SCOPE> <folder>: <status>`.
export function memoryLines(theme: Theme, details: readonly string[]): string[] {
  return details.map((line) => {
    const scope = /^(GLOBAL|PROJECT|PATH)\b/.exec(line)?.[1] as keyof typeof Fallbacks | undefined;
    if (!scope) return theme.fg("error", line);
    const rest = line.slice(scope.length + 1);
    const split = rest.lastIndexOf(": ");
    const where = split < 0 ? rest : rest.slice(0, split);
    const status = split < 0 ? "" : rest.slice(split + 2);
    const color = extensionColor(theme, `three-level-memory.${scope.toLowerCase()}`,
      Fallbacks[scope]);
    return theme.style(scope.padEnd(8), { fg: color, bold: true }) +
      theme.fg("text", tilde(where)) + (status ? theme.fg("dim", `  ${status}`) : "");
  });
}
