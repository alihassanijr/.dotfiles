// Searching the transcript with Vim patterns: compile, find every match, step between them, and
// the word under the cursor for `*` and `#`. Matches are per row, as Vim's are per line. No Pi
// imports.

import type { Point, TextDocument } from "./motion.ts";
import { VimRegExp } from "./regexp/regexp.ts";

export interface Match {
  row: number;
  // UTF-16 offsets into the row's text, end exclusive.
  start: number;
  end: number;
}

export interface SearchOptions {
  ignorecase: boolean;
  smartcase: boolean;
}

// As `set ignorecase smartcase` in the user's vimrc. `*` and `#` ignore smartcase, as in Vim.
export const TypedSearch: SearchOptions = { ignorecase: true, smartcase: true };
export const WordSearch: SearchOptions = { ignorecase: true, smartcase: false };

// A global, plain RegExp for `pattern`. Throws a SyntaxError (VimRegExpSyntaxError) for an
// invalid or unsupported pattern; its message names the problem.
export function compileSearch(pattern: string, options: SearchOptions): RegExp {
  const vim = new VimRegExp(pattern, { ...options, stringMatch: true, flags: "g" });
  // A plain copy: matchAll clones its RegExp, and cloning a VimRegExp parses the pattern again.
  return new RegExp(vim.source, vim.flags);
}

// Every match in rows [from, to). An empty match counts once, as Vim's `^` does.
export function findMatches(document: TextDocument, regex: RegExp, from = 0,
  to = document.lineCount): Match[] {
  const matches: Match[] = [];
  for (let row = from; row < to; row++) {
    for (const found of document.text(row).matchAll(regex)) {
      matches.push({ row, start: found.index, end: found.index + found[0].length });
    }
  }
  return matches;
}

function after(match: Match, point: Point): boolean {
  return match.row > point.row || (match.row === point.row && match.start > point.col);
}

function before(match: Match, point: Point): boolean {
  return match.row < point.row || (match.row === point.row && match.start < point.col);
}

export interface Step {
  match: Match;
  // The search ran past the end (or start) and continued from the other side, as Vim's
  // `wrapscan` does.
  wrapped: boolean;
}

// The match `count` steps from `point` in `direction`, wrapping around, or undefined when there
// is none at all.
export function stepMatch(matches: readonly Match[], point: Point, direction: 1 | -1,
  count: number): Step | undefined {
  if (!matches.length) return undefined;
  let wrapped = false;
  let current: Point = point;
  let match: Match | undefined;
  for (let step = 0; step < count; step++) {
    match = direction > 0 ?
      matches.find((candidate) => after(candidate, current)) :
      matches.findLast((candidate) => before(candidate, current));
    if (!match) {
      wrapped = true;
      match = direction > 0 ? matches[0] : matches.at(-1)!;
    }
    current = { row: match.row, col: match.start };
  }
  return match && { match, wrapped };
}

const KeywordChar = /[\p{L}\p{N}_]/u;
const NonBlank = /\S/u;

export interface Word {
  text: string;
  start: number;
  // True for a run of keyword characters; false for other non-blank characters.
  keyword: boolean;
}

// The word `*` uses at `col` of a line.
export function wordAt(text: string, col: number): Word | undefined {
  const chars = [...text];
  const offsets: number[] = [];
  for (let offset = 0, index = 0; index < chars.length; index++) {
    offsets.push(offset);
    offset += chars[index].length;
  }
  const startIndex = Math.max(0, offsets.findIndex((offset) => offset >= col));
  const run = (test: RegExp): Word | undefined => {
    let first = chars.findIndex((char, index) => index >= startIndex && test.test(char));
    if (first < 0) return undefined;
    // Back up to the start of the run the cursor sits in.
    while (first > 0 && test.test(chars[first - 1])) first--;
    let last = first;
    while (last + 1 < chars.length && test.test(chars[last + 1])) last++;
    return {
      text: chars.slice(first, last + 1).join(""),
      start: offsets[first],
      keyword: test === KeywordChar,
    };
  };
  // Vim's order: the keyword under the cursor, else the next keyword on the line, else the
  // non-blank run under or after the cursor.
  return run(KeywordChar) ?? run(NonBlank);
}

// A pattern that matches `word` literally; whole words only when `whole` and the word is a
// keyword, as Vim's `*` does.
export function wordPattern(word: Word, whole: boolean): string {
  const literal = `\\V${word.text.replaceAll("\\", "\\\\")}`;
  return whole && word.keyword ? `\\<${literal}\\>` : literal;
}
