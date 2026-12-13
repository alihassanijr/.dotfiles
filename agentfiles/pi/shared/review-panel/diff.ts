import { generateDiffString, renderDiff } from "@earendil-works/pi-coding-agent";
import { plain } from "./panel.ts";

export interface Change {
  file: string;
  before?: string;
  after: string;
}

// Use Pi's own numbered +/- format. Clean untrusted text before adding theme escapes.
export function reviewDiff({ before, after }: Change): string | undefined {
  if (before === undefined || before === after) return undefined;
  const { diff } = generateDiffString(plain(before), plain(after), 3);
  // Fall back to the full proposal, never an empty review. Paths live in the fixed header.
  return diff ? renderDiff(diff) : undefined;
}
