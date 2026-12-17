// Edit previews with syntax colors. Pi 1.10 draws an edit's diff in plain red, green and grey:
// its renderDiff ignores the file's language. Redraw the same diff lines with Pi's own
// highlighter, and mark added and removed lines with a faint line background instead.
import { getLanguageFromPath, highlightCode, type Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { diffTints, paint } from "../../shared/review-panel/panel.ts";

// Pi's diff line format: "+123 code", "-123 code", " 123 code", or "     ..." between hunks.
const DiffLine = /^([+-\s])(\s*\d*)\s(.*)$/;

interface Line {
  sign: string;
  number: string;
  code: string;
}

// Highlight each hunk's old side (context and removed lines) and new side (context and added
// lines) as one block each, so strings and comments spanning lines keep their colors.
function highlightSides(lines: readonly Line[], lang: string | undefined): string[] {
  const colored = lines.map((line) => line.code);
  let start = 0;
  for (let index = 0; index <= lines.length; index++) {
    if (index < lines.length && lines[index].number.trim()) continue;
    for (const side of ["-", "+"]) {
      const members: number[] = [];
      for (let line = start; line < index; line++) {
        if (lines[line].sign === " " || lines[line].sign === side) members.push(line);
      }
      if (!members.length) continue;
      const highlighted = highlightCode(members.map((line) => lines[line].code).join("\n"), lang);
      members.forEach((line, position) => {
        if (lines[line].sign === side || side === "+") colored[line] = highlighted[position] ?? colored[line];
      });
    }
    start = index + 1;
  }
  return colored;
}

// The diff as full-width rows with `pad` columns on each side, or undefined for a format this
// doesn't recognize (Pi's own rows stay).
export function diffRows(diff: string, file: string | undefined, theme: Theme, width: number,
  pad: number): string[] | undefined {
  const lines: Line[] = [];
  for (const text of diff.split("\n")) {
    const match = DiffLine.exec(text);
    if (!match) return undefined;
    lines.push({ sign: match[1], number: match[2], code: match[3].replace(/\t/g, "   ") });
  }
  const colored = highlightSides(lines, file ? getLanguageFromPath(file) : undefined);
  const [added, removed] = diffTints(theme);
  const side = " ".repeat(pad);
  const inner = Math.max(1, width - 2 * pad);
  const rows: string[] = [];
  lines.forEach((line, index) => {
    const token = line.sign === "+" ? "toolDiffAdded" : line.sign === "-" ? "toolDiffRemoved" :
      "toolDiffContext";
    const gutter = `${line.sign}${line.number} `;
    const room = Math.max(1, inner - visibleWidth(gutter));
    // A line between hunks has no number; it stays plain.
    const text = line.number.trim() ? colored[index] : theme.fg("toolDiffContext", line.code);
    const parts = wrapTextWithAnsi(text, room);
    if (!parts.length) parts.push("");
    parts.forEach((part, position) => {
      const lead = position === 0 ? theme.fg(token, gutter) : " ".repeat(visibleWidth(gutter));
      const body = lead + part;
      const row = side + body + " ".repeat(Math.max(0, inner - visibleWidth(body))) + side;
      rows.push(line.sign === "+" ? paint(row, added) : line.sign === "-" ? paint(row, removed) : row);
    });
  });
  return rows;
}
