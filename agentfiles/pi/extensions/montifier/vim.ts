// Vim mode: the composer gives way to a pill, the canvas takes the theme's Vim color, and Vim keys
// move a cursor through the conversation: motions with counts, `J`/`K` by message, `/` and `?`
// with Vim patterns, `n` `N` `*` `#`, `v` `V` and `y`, and `i` to edit a message, `u` to undo.
// Fullscreen uses Pi's viewport. Regular mode shows a slice of the same transcript over the
// visible rows. Pure logic lives in ./vim/, Pi's internals in ./vim/compat.ts only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  copyToClipboard, type ExtensionAPI, type ExtensionContext, getSelectListTheme, type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  colorToHex, compositeTuiLine, decodeKittyPrintable, Editor, isKeyRelease, type KeyId,
  matchesKey, parseKey, type ScrollView, truncateToWidth, type TUI, visibleWidth,
} from "@earendil-works/pi-tui";
import { extensionColor, themeColor } from "../../shared/theme.ts";
import { hideJumpToLatest } from "./vim/compat.ts";
import { activeEdits, type EditTarget } from "./vim/edits.ts";
import { type Command, VimKeys } from "./vim/keys.ts";
import { editLine, insert, type Line } from "./vim/line.ts";
import {
  applyMotion, type Cursor, firstNonBlank, follow, type Point, ScrollOff,
} from "./vim/motion.ts";
import {
  compileSearch, findMatches, type SearchOptions, stepMatch, TypedSearch, wordAt, wordPattern,
  WordSearch,
} from "./vim/search.ts";
import { activeTranscript, isImageRow, type Transcript } from "./vim/transcript.ts";

const DefaultKey = "ctrl+p";
// The footer's powerline caps, pointing outward.
const LeftCap = "\ue0b2";
const RightCap = "\ue0b0";
const Inverse = (text: string) => `\x1b[7m${text}\x1b[27m`;
const Hint = "j/k ^D/^U ^F/^B gg/G · J/K message · zM/zR fold · / ? n N * # · v V y · i edit · " +
  "u undo · q quit";
const BracketedPaste = /\x1b\[20[01]~/g;

// Search patterns kept for Up and Down in the search line, unless config.json says otherwise.
const DefaultSearchHistory = 100;
const MaxSearchHistory = 10_000;

// config.json beside this file, whatever the installer names the extension's directory.
function readConfig(): { vimModeKey?: unknown; vimSearchHistory?: unknown } {
  try {
    return JSON.parse(readFileSync(fileURLToPath(new URL("./config.json", import.meta.url)),
      "utf8"));
  } catch {
    // No config, or an unreadable one: the defaults.
    return {};
  }
}

// `vimModeKey` in config.json, or the default.
function configuredKey(): KeyId {
  const { vimModeKey } = readConfig();
  return typeof vimModeKey === "string" && vimModeKey.trim() ? vimModeKey.trim() as KeyId :
    DefaultKey;
}

// `vimSearchHistory` in config.json: how many search patterns Up and Down remember.
function searchHistoryLimit(): number {
  const { vimSearchHistory } = readConfig();
  return typeof vimSearchHistory === "number" && Number.isFinite(vimSearchHistory) ?
    Math.max(1, Math.min(MaxSearchHistory, Math.floor(vimSearchHistory))) : DefaultSearchHistory;
}

// Search patterns, oldest first, for as long as Pi runs.
const searchHistory: string[] = [];

function rememberSearch(pattern: string): void {
  const index = searchHistory.indexOf(pattern);
  if (index >= 0) searchHistory.splice(index, 1);
  searchHistory.push(pattern);
  searchHistory.splice(0, Math.max(0, searchHistory.length - searchHistoryLimit()));
}

// A key as Vim mode names it: printable characters as themselves (`J`, `#`, `/`), others as Pi
// names them (`ctrl+d`, `escape`, `pageDown`).
function keyName(data: string): string | undefined {
  if (!data.includes("\x1b") && [...data].length === 1) {
    const code = data.codePointAt(0)!;
    if (code >= 32 && code !== 127) return data;
  }
  const printable = decodeKittyPrintable(data);
  if (printable) return printable;
  const key = parseKey(data);
  if (key && /^shift\+[a-z]$/.test(key)) return key.slice(-1).toUpperCase();
  return key;
}

// Text typed or pasted into the search line, if `data` is text.
function typedText(data: string): string | undefined {
  if (data.includes("\x1b[200~")) return data.replace(BracketedPaste, "").replace(/[\r\n]+/g, " ");
  const name = keyName(data);
  return name && [...name].length === 1 ? name : undefined;
}

type Mode = "normal" | "visual" | "visualLine" | "visualBlock" | "search" | "insert";

const isSelecting = (mode: Mode) =>
  mode === "visual" || mode === "visualLine" || mode === "visualBlock";

interface SearchSpec {
  pattern: string;
  direction: 1 | -1;
  options: SearchOptions;
}

interface Typing {
  line: Line;
  direction: 1 | -1;
  origin: { cursor: Cursor; top: number };
  // The pattern as typed so far, compiled, when it is valid: the matches show as it grows.
  preview: RegExp | undefined;
  // Browsing the search history with Up and Down: what was typed before, and the entry shown.
  browse?: { prefix: string; index: number };
}

interface Editing {
  target: EditTarget;
  editor: Editor;
  original: string;
}

const Labels: Record<Mode, string> = {
  normal: " VIM MODE ", visual: " VISUAL ", visualLine: " V-LINE ", visualBlock: " V-BLOCK ",
  search: " SEARCH ",
  insert: " INSERT ",
};

// A string's last character start at or after `col` ends here: for inclusive selections.
function charEnd(text: string, col: number): number {
  const code = text.codePointAt(col);
  return code === undefined ? col : col + (code > 0xffff ? 2 : 1);
}

// Lines without the indentation they all share, as a copy should have them.
function dedent(lines: readonly string[]): string[] {
  const indents = lines.filter((line) => line.trim()).map((line) => line.search(/\S/));
  const shared = indents.length ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(Math.min(shared, line.search(/\S|$/))));
}

class VimSession {
  private mode: Mode = "normal";
  private cursor: Cursor = { row: 0, col: 0, want: 0 };
  private anchor: Point = { row: 0, col: 0 };
  private readonly keys = new VimKeys();
  private typing: Typing | undefined;
  private editing: Editing | undefined;
  private message: { text: string; error: boolean } | undefined;
  private readonly wasFollowing: boolean;
  private restored = false;
  // Space hides the matches of the last search; `n`, `N` and a new search show them again.
  private highlight = true;
  private readonly showJumpToLatest: () => void;

  constructor(
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly ctx: ExtensionContext,
    private readonly exitKey: KeyId,
    private readonly done: () => void,
    private readonly transcript: Transcript | undefined,
    private readonly view: ScrollView | undefined,
    private readonly restoreCanvas: () => void,
  ) {
    this.wasFollowing = view?.isFollowingEnd ?? false;
    this.showJumpToLatest = view ? hideJumpToLatest(tui) : () => {};
    if (!transcript || !view) return;
    // Start on the last row with text that is in view.
    let row = Math.min(transcript.lineCount - 1, view.scrollTop + view.viewportHeight - 1);
    while (row > view.scrollTop && !transcript.text(row).trim()) row--;
    const col = firstNonBlank(transcript.text(row));
    this.cursor = { row, col, want: col };
    transcript.painter = (rows, width, offset) => this.paint(rows, width, offset);
    tui.requestRender();
  }

  // Pi hands viewport keys (Ctrl+F/B, page keys) to a focused component that asks for them.
  get capturesViewportInput(): boolean {
    return !!this.view;
  }

  // Pi tells the focused component; the editor needs it to place the terminal cursor.
  set focused(value: boolean) {
    if (this.editing) this.editing.editor.focused = value;
  }

  get focused(): boolean {
    return this.editing?.editor.focused ?? false;
  }

  // --- Drawing ---

  private pill(label: string): string {
    const paper = extensionColor(this.theme, "montifier.vim.pill", "accent");
    const ink = extensionColor(this.theme, "montifier.vim.pillText", "toolPendingBg");
    return this.theme.style(LeftCap, { fg: paper }) +
      this.theme.style(label, { fg: ink, bg: paper, bold: true }) +
      this.theme.style(RightCap, { fg: paper });
  }

  render(width: number): string[] {
    const pill = this.pill(Labels[this.mode]);
    if (this.mode === "insert" && this.editing) {
      const what = this.editing.target.role === "user" ? "your message" : "the answer";
      const status = this.message ?
        this.theme.fg(this.message.error ? "error" : "muted", this.message.text) :
        this.theme.fg("muted", `editing ${what} · Esc saves · Ctrl+C cancels · u undoes later`);
      return [truncateToWidth(`  ${pill}  ${status}`, width), ...this.editing.editor.render(width)];
    }
    if (this.mode === "search" && this.typing) {
      const { text, at } = this.typing.line;
      const end = charEnd(text, at);
      const prompt = (this.typing.direction > 0 ? "/" : "?") + text.slice(0, at) +
        Inverse(text.slice(at, end) || " ") + text.slice(end);
      return ["", truncateToWidth(`  ${pill}  ${prompt}`, width), ""];
    }
    let status: string;
    if (!this.view) {
      status = this.theme.fg("muted", `transcript unavailable · i, q, Esc or ${this.exitKey}: ` +
        "back to the prompt");
    } else if (this.message) {
      status = this.theme.fg(this.message.error ? "error" : "text", this.message.text);
    } else {
      const pending = this.keys.pending ? this.theme.fg("text", `${this.keys.pending}  `) : "";
      status = pending + this.theme.fg("muted", Hint);
    }
    return ["", truncateToWidth(`  ${pill}  ${status}`, width), ""];
  }

  // Paints the rows in view: matches of the current search, the selection, the cursor.
  private paint(rows: readonly string[], width: number, offset: number): readonly string[] {
    const view = this.view;
    const transcript = this.transcript;
    if (!view || !transcript || this.mode === "insert") return rows;
    const top = view.scrollTop;
    const bottom = Math.min(offset + rows.length, top + view.viewportHeight);
    const regex = this.mode === "search" ? this.typing?.preview :
      this.highlight ? this.lastRegex() : undefined;
    const matches = regex ? findMatches(transcript, regex, top, bottom) : [];
    const selection = this.selectionSpans(top, bottom);
    if (!matches.length && !selection.size && (this.cursor.row < top || this.cursor.row >= bottom)) {
      return rows;
    }
    const painted = rows.slice();
    const matchBg = extensionColor(this.theme, "montifier.vim.match", "selectedBg");
    const currentBg = extensionColor(this.theme, "montifier.vim.currentMatch", "warning");
    const currentText = extensionColor(this.theme, "montifier.vim.currentMatchText", "text");
    const selectionBg = extensionColor(this.theme, "montifier.vim.selection", "selectedBg");
    const span = (row: number, start: number, end: number, style: (text: string) => string) => {
      const line = painted[row - offset];
      if (line === undefined || isImageRow(line)) return;
      const text = transcript.text(row);
      // Padded past the end of the row, so a block selection stays a rectangle.
      const segment = text.slice(start, Math.max(start, end)).padEnd(Math.max(1, end - start));
      const column = visibleWidth(text.slice(0, start));
      painted[row - offset] = compositeTuiLine(line, style(segment), column, Math.max(1,
        visibleWidth(segment)), Math.max(width, visibleWidth(line)));
    };
    for (const match of matches) {
      const current = match.row === this.cursor.row && match.start === this.cursor.col;
      span(match.row, match.start, match.end, (text) => current ?
        this.theme.style(text, { bg: currentBg, fg: currentText }) :
        this.theme.style(text, { bg: matchBg }));
    }
    for (const [row, [start, end]] of selection) {
      span(row, start, end, (text) => this.theme.style(text, { bg: selectionBg }));
    }
    if (this.cursor.row >= top && this.cursor.row < bottom) {
      const text = transcript.text(this.cursor.row);
      // In a block the cursor may sit past the end of its row.
      const col = this.mode === "visualBlock" ? this.blockCursorCol() : this.cursor.col;
      span(this.cursor.row, col, Math.max(col + 1, charEnd(text, col)), Inverse);
    }
    return painted;
  }

  // Selected columns per row in [top, bottom); end exclusive.
  private selectionSpans(top: number, bottom: number): Map<number, [number, number]> {
    const spans = new Map<number, [number, number]>();
    if (!this.transcript || !isSelecting(this.mode)) return spans;
    const [first, last] = this.orderedSelection();
    if (this.mode === "visualBlock") {
      const [left, right] = this.blockColumns();
      for (let row = Math.max(top, first.row); row <= Math.min(bottom - 1, last.row); row++) {
        spans.set(row, [left, right]);
      }
      return spans;
    }
    for (let row = Math.max(top, first.row); row <= Math.min(bottom - 1, last.row); row++) {
      const text = this.transcript.text(row);
      if (this.mode === "visualLine") {
        spans.set(row, [0, Math.max(1, text.length)]);
        continue;
      }
      const start = row === first.row ? first.col : 0;
      const end = row === last.row ? charEnd(text, last.col) : text.length;
      spans.set(row, [start, Math.max(start + 1, end)]);
    }
    return spans;
  }

  // A block's columns, end exclusive: from the leftmost of anchor and cursor through the
  // character under the rightmost.
  private blockColumns(): [number, number] {
    const cursor = this.blockCursorCol();
    const left = Math.min(this.anchor.col, cursor);
    // `$` takes every row to the end of the longest selected row.
    if (this.cursor.want === Number.MAX_SAFE_INTEGER) return [left, this.blockWidth()];
    return [left, Math.max(this.anchor.col, cursor) + 1];
  }

  // The longest selected row: how far right a block reaches, whatever row the cursor is on.
  private blockWidth(): number {
    const transcript = this.transcript!;
    const [first, last] = this.orderedSelection();
    let width = 1;
    for (let row = first.row; row <= last.row; row++) {
      width = Math.max(width, transcript.text(row).length);
    }
    return width;
  }

  // The cursor's column in a block: its wanted column, which may be past the end of a short
  // row, as Vim's virtual columns are.
  private blockCursorCol(): number {
    if (this.cursor.want === Number.MAX_SAFE_INTEGER) return this.blockWidth() - 1;
    return Math.max(this.cursor.col, this.cursor.want);
  }

  private orderedSelection(): [Point, Point] {
    const anchor = this.anchor;
    const cursor = this.cursor;
    const anchorFirst = anchor.row < cursor.row ||
      (anchor.row === cursor.row && anchor.col <= cursor.col);
    return anchorFirst ? [anchor, cursor] : [cursor, anchor];
  }

  // --- Keys ---

  handleInput(data: string): void {
    if (isKeyRelease(data)) return;
    if (this.mode === "insert") return this.insertInput(data);
    if (this.mode === "search") return this.searchInput(data);
    if (matchesKey(data, this.exitKey) && !this.keys.pending) return this.close();
    const key = keyName(data);
    if (!key) return;
    if (!this.view || !this.transcript) {
      if (key === "i" || key === "q" || key === "escape") this.close();
      return;
    }
    this.message = undefined;
    this.syncCursorToView();
    if (isSelecting(this.mode) && this.visualKey(key)) {
      this.tui.requestRender();
      return;
    }
    if (key === " " && !this.keys.pending && this.mode === "normal") {
      this.highlight = false;
      this.tui.requestRender();
      return;
    }
    const command = this.keys.press(key);
    if (command) this.run(command);
    this.tui.requestRender();
  }

  // Keys that mean something else while selecting. True when `key` was one of them.
  private visualKey(key: string): boolean {
    if (key === "escape" && !this.keys.pending) {
      this.mode = "normal";
      return true;
    }
    if (key === "y") {
      void this.yank(this.selectedText());
      this.mode = "normal";
      return true;
    }
    if (key === "v" || key === "V" || key === "ctrl+v") {
      const wanted: Mode = key === "V" ? "visualLine" : key === "v" ? "visual" : "visualBlock";
      this.mode = this.mode === wanted ? "normal" : wanted;
      return true;
    }
    if (key === "o") {
      const anchor = this.anchor;
      this.anchor = { row: this.cursor.row, col: this.cursor.col };
      this.cursor = { ...anchor, want: anchor.col };
      this.reveal();
      return true;
    }
    // `i` starts a text object in Vim's visual mode; this mode has none.
    return key === "i";
  }

  private run(command: Command): void {
    const transcript = this.transcript!;
    const view = this.view!;
    switch (command.kind) {
      case "motion": {
        // In a block, `l` goes past the end of a short row, up to the longest selected row.
        if (this.mode === "visualBlock" && command.motion === "right") {
          const col = Math.min(this.blockWidth() - 1, this.blockCursorCol() + (command.count ?? 1));
          const text = transcript.text(this.cursor.row);
          this.cursor = { row: this.cursor.row, col: Math.min(col, Math.max(0, text.length - 1)),
            want: col };
          return;
        }
        if (this.mode === "visualBlock" && command.motion === "left") {
          const col = Math.max(0, this.blockCursorCol() - (command.count ?? 1));
          const text = transcript.text(this.cursor.row);
          this.cursor = { row: this.cursor.row, col: Math.min(col, Math.max(0, text.length - 1)),
            want: col };
          return;
        }
        const moved = applyMotion(command.motion, command.count, this.cursor,
          { top: view.scrollTop, height: view.viewportHeight }, transcript,
          () => transcript.blocks());
        this.cursor = moved.cursor;
        view.scrollTo(moved.top, { disableFollow: true });
        return;
      }
      case "fold": {
        if (this.mode !== "normal") return;
        const header = transcript.fold(this.cursor.row, command.open);
        if (header !== undefined) this.moveTo(header, firstNonBlank(transcript.text(header)));
        else this.notify("No foldable box here", false);
        return;
      }
      case "search":
        this.typing = {
          line: { text: "", at: 0 }, direction: command.direction, preview: undefined,
          origin: { cursor: { ...this.cursor }, top: view.scrollTop },
        };
        this.mode = "search";
        return;
      case "repeatSearch": {
        const last = this.lastSearch;
        if (!last) {
          this.notify("E35: No previous regular expression", true);
          return;
        }
        const direction = command.reverse ? -last.direction as 1 | -1 : last.direction;
        this.find(last, direction, command.count, this.cursor);
        return;
      }
      case "searchWord": {
        const word = wordAt(transcript.text(this.cursor.row), this.cursor.col);
        if (!word) {
          this.notify("E348: No string under cursor", true);
          return;
        }
        const spec = {
          pattern: wordPattern(word, command.whole), direction: command.direction,
          options: WordSearch,
        };
        this.lastSearch = spec;
        // From the word's start, so `#` does not stop on the word itself.
        this.find(spec, command.direction, command.count, { row: this.cursor.row, col: word.start });
        return;
      }
      case "visual":
      case "visualBlock":
        this.anchor = { row: this.cursor.row, col: this.cursor.col };
        this.mode = command.kind === "visualBlock" ? "visualBlock" :
          command.line ? "visualLine" : "visual";
        return;
      case "yankLines": {
        const last = Math.min(transcript.lineCount - 1, this.cursor.row + command.count - 1);
        const lines: string[] = [];
        for (let row = this.cursor.row; row <= last; row++) lines.push(transcript.text(row));
        void this.yank(dedent(lines).join("\n") + "\n");
        return;
      }
      case "undo":
      case "redo": {
        const edits = activeEdits();
        if (!edits) {
          this.notify("Nothing to undo in this session", true);
          return;
        }
        this.notify(edits.step(command.kind, command.count), false);
        this.redisplayEdits();
        return;
      }
      case "insert":
        return this.startEdit();
      case "exit":
        return this.close();
    }
  }

  private notify(text: string, error: boolean): void {
    this.message = { text, error };
  }

  // After the wheel moved the view, the cursor comes along, as Vim's does.
  private syncCursorToView(): void {
    const view = this.view!;
    const transcript = this.transcript!;
    const top = view.scrollTop;
    const height = view.viewportHeight;
    const margin = Math.min(ScrollOff, Math.floor((height - 1) / 2));
    // At either end of the transcript the view cannot move, so the margin there is zero, as in
    // motion.ts. Without this the last rows were out of reach: every key pulled the cursor back
    // up by the margin, since the view could not scroll down to make room.
    const maxTop = Math.max(0, transcript.lineCount - height);
    const low = top === 0 ? 0 : top + margin;
    const high = top >= maxTop ? transcript.lineCount - 1 : top + height - 1 - margin;
    if (this.cursor.row >= low && this.cursor.row <= high) return;
    const row = Math.max(low, Math.min(high, this.cursor.row));
    const col = firstNonBlank(transcript.text(row));
    this.cursor = { row, col, want: col };
  }

  private moveTo(row: number, col: number): void {
    this.cursor = { row, col, want: col };
    this.reveal();
  }

  private reveal(): void {
    const view = this.view!;
    const top = follow(this.cursor.row, { top: view.scrollTop, height: view.viewportHeight },
      this.transcript!.lineCount);
    view.scrollTo(top, { disableFollow: true });
  }

  // --- Search ---

  private lastSearch: SearchSpec | undefined;
  private compiled: { spec: SearchSpec; regex: RegExp } | undefined;

  private lastRegex(): RegExp | undefined {
    const spec = this.lastSearch;
    if (!spec) return undefined;
    if (this.compiled?.spec !== spec) {
      try {
        this.compiled = { spec, regex: compileSearch(spec.pattern, spec.options) };
      } catch {
        return undefined;
      }
    }
    return this.compiled.regex;
  }

  // Moves to the match `count` steps from `from`. False when there is none.
  private find(spec: SearchSpec, direction: 1 | -1, count: number, from: Point): boolean {
    let regex: RegExp;
    try {
      regex = compileSearch(spec.pattern, spec.options);
    } catch (error) {
      this.notify(error instanceof Error ? error.message : String(error), true);
      return false;
    }
    const step = stepMatch(findMatches(this.transcript!, regex), from, direction, count);
    if (!step) {
      this.notify(`E486: Pattern not found: ${spec.pattern}`, true);
      return false;
    }
    this.moveTo(step.match.row, step.match.start);
    this.highlight = true;
    if (step.wrapped) {
      this.notify(direction > 0 ? "search hit BOTTOM, continuing at TOP" :
        "search hit TOP, continuing at BOTTOM", true);
    } else {
      this.notify(`${direction > 0 ? "/" : "?"}${spec.pattern}`, false);
    }
    return true;
  }

  private searchInput(data: string): void {
    const typing = this.typing!;
    const key = keyName(data);
    const restore = () => {
      this.cursor = typing.origin.cursor;
      this.view!.scrollTo(typing.origin.top, { disableFollow: true });
    };
    const leave = () => {
      this.typing = undefined;
      this.mode = "normal";
    };
    if (key === "escape" || key === "ctrl+c" ||
        (key === "backspace" && typing.line.text === "")) {
      restore();
      leave();
    } else if (key === "enter") {
      restore();
      leave();
      // An empty pattern searches for the last one again, as in Vim.
      const pattern = typing.line.text || this.lastSearch?.pattern;
      if (pattern) {
        rememberSearch(pattern);
        const spec = { pattern, direction: typing.direction, options: TypedSearch };
        this.lastSearch = spec;
        this.find(spec, typing.direction, 1, this.cursor);
      }
    } else {
      // Up and Down go through earlier patterns that start with what was typed, as in Vim.
      if (key === "up" || key === "down") {
        if (!this.browseHistory(typing, key === "up" ? -1 : 1)) return;
        this.preview(typing);
        this.tui.requestRender();
        return;
      }
      typing.browse = undefined;
      // Arrows, Alt+arrows, Ctrl+A/E and the other readline keys move and delete in the line.
      const edited = key ? editLine(typing.line, key) : undefined;
      if (edited) {
        typing.line = edited;
      } else {
        const text = typedText(data);
        if (text === undefined) return;
        typing.line = insert(typing.line, text);
      }
      this.preview(typing);
    }
    this.tui.requestRender();
  }

  // Shows the previous (-1) or next (1) remembered pattern that starts with what was typed;
  // past the newest, what was typed. False when there is nothing to show.
  private browseHistory(typing: Typing, direction: -1 | 1): boolean {
    const browse = typing.browse ?? { prefix: typing.line.text, index: searchHistory.length };
    let index = browse.index + direction;
    while (index >= 0 && index < searchHistory.length &&
      !searchHistory[index].startsWith(browse.prefix)) index += direction;
    if (index < 0) return false;
    if (index >= searchHistory.length) {
      if (browse.index >= searchHistory.length) return false;
      typing.browse = { ...browse, index: searchHistory.length };
      typing.line = { text: browse.prefix, at: browse.prefix.length };
      return true;
    }
    typing.browse = { ...browse, index };
    typing.line = { text: searchHistory[index], at: searchHistory[index].length };
    return true;
  }

  // Moves to the first match of the pattern typed so far, as `incsearch` does.
  private preview(typing: Typing): void {
    this.cursor = typing.origin.cursor;
    this.view!.scrollTo(typing.origin.top, { disableFollow: true });
    typing.preview = undefined;
    if (!typing.line.text) return;
    let regex: RegExp;
    try {
      regex = compileSearch(typing.line.text, TypedSearch);
    } catch {
      // Half a pattern: no preview until it is valid again.
      return;
    }
    typing.preview = regex;
    const step = stepMatch(findMatches(this.transcript!, regex), typing.origin.cursor,
      typing.direction, 1);
    if (step) this.moveTo(step.match.row, step.match.start);
  }

  // --- Copy ---

  private selectedText(): string {
    const transcript = this.transcript!;
    const [first, last] = this.orderedSelection();
    const lines: string[] = [];
    if (this.mode === "visualBlock") {
      const [left, right] = this.blockColumns();
      for (let row = first.row; row <= last.row; row++) {
        lines.push(transcript.text(row).slice(left, right).trimEnd());
      }
      return lines.join("\n");
    }
    for (let row = first.row; row <= last.row; row++) lines.push(transcript.text(row));
    if (this.mode === "visualLine") return dedent(lines).join("\n") + "\n";
    lines[lines.length - 1] = lines.at(-1)!.slice(0, charEnd(lines.at(-1)!, last.col));
    lines[0] = lines[0].slice(first.col);
    return [lines[0], ...dedent(lines.slice(1))].join("\n");
  }

  private async yank(text: string): Promise<void> {
    const count = text.split("\n").filter((line, index, all) =>
      index < all.length - 1 || line !== "").length;
    try {
      await copyToClipboard(text);
      this.notify(count === 1 ? "1 line yanked" : `${count} lines yanked`, false);
    } catch (error) {
      this.notify(`Copy failed: ${error instanceof Error ? error.message : String(error)}`, true);
    }
    this.tui.requestRender();
  }

  // --- Editing a message ---

  private startEdit(): void {
    const edits = activeEdits();
    const block = this.transcript!.blockAt(this.cursor.row);
    const target = block && edits?.target(block.component);
    // On anything but a user message or an answer, `i` goes back to the prompt as before.
    if (!edits || !target) return this.close();
    if (!this.ctx.isIdle()) {
      this.notify("Wait until the current response finishes, then edit.", true);
      return;
    }
    const editor = new Editor(this.tui, {
      borderColor: (text) => this.theme.fg("accent", text),
      selectList: getSelectListTheme(),
    }, { paddingX: 1 });
    // Enter adds a line here; Esc saves.
    editor.disableSubmit = true;
    const original = edits.text(target);
    editor.setText(original);
    editor.focused = true;
    this.editing = { target, editor, original };
    this.mode = "insert";
  }

  private insertInput(data: string): void {
    const editing = this.editing!;
    if (matchesKey(data, "escape")) {
      this.saveEdit(editing);
    } else if (matchesKey(data, "ctrl+c")) {
      this.endEdit();
      this.notify("Edit cancelled", false);
    } else if (matchesKey(data, "enter")) {
      editing.editor.insertTextAtCursor("\n");
    } else {
      editing.editor.handleInput(data);
    }
    this.tui.requestRender();
  }

  private saveEdit(editing: Editing): void {
    const text = editing.editor.getExpandedText();
    if (text === editing.original) {
      this.endEdit();
      this.notify("No changes", false);
      return;
    }
    if (!text.trim()) {
      this.notify("An empty message cannot be saved; Ctrl+C cancels.", true);
      return;
    }
    const edits = activeEdits();
    // `save` returns nothing on success and the problem otherwise.
    const error = edits ? edits.save(editing.target, text) : "Editing is unavailable here.";
    if (error) {
      // The editor stays open, so the text is not lost.
      this.notify(error, true);
      return;
    }
    edits?.display(editing.target.component, editing.target.id);
    this.endEdit();
    const what = editing.target.role === "user" ? "Your message" : "The answer";
    this.notify(`${what} is edited for the rest of the conversation · u undoes`, false);
  }

  private endEdit(): void {
    this.editing = undefined;
    this.mode = "normal";
  }

  // After undo or redo, show each message as the model now sees it.
  private redisplayEdits(): void {
    const edits = activeEdits();
    if (!edits || !this.transcript) return;
    for (const block of this.transcript.blocks()) {
      if (block.kind !== "user" && block.kind !== "assistant") continue;
      const target = edits.target(block.component);
      if (target) edits.display(block.component, target.id);
    }
  }

  // --- Leaving ---

  private close(): void {
    this.release();
    this.done();
  }

  // Also when the session ends while Vim mode is open.
  release(): void {
    if (this.restored) return;
    this.restored = true;
    if (this.transcript) this.transcript.painter = undefined;
    this.showJumpToLatest();
    // Back at the prompt, the transcript follows new output again if it did before.
    if (this.wasFollowing) this.view?.scrollToEnd();
    this.transcript?.closeRegularView();
    this.restoreCanvas();
    this.tui.requestRender();
  }

  invalidate(): void {}
}

function vimMode(tui: TUI, theme: Theme, ctx: ExtensionContext, key: KeyId, done: () => void) {
  const terminal = tui.terminal;
  // Only a theme that supplies a Vim canvas changes the terminal's background.
  const canvas = themeColor(theme, "montifier.vim.canvas");
  const reset = () => terminal.write("\x1b]111\x07");
  if (canvas) {
    terminal.write(`\x1b]11;${colorToHex(canvas)}\x07`);
    process.once("exit", reset);
  }
  // Back to the canvas Montifier keeps for the theme, or the terminal's own.
  const restoreCanvas = () => {
    if (!canvas) return;
    process.off("exit", reset);
    if (theme.name !== "monty") return reset();
    const own = extensionColor(theme, "montifier.canvas", "toolPendingBg");
    terminal.write(`\x1b]11;${colorToHex(own)}\x07`);
  };
  const transcript = activeTranscript();
  const view = transcript?.openView(tui);
  const session = new VimSession(tui, theme, ctx, key, done, transcript, view,
    restoreCanvas);
  return Object.assign(session, { dispose: () => session.release() });
}

/** Registers the shortcut that opens Vim mode in place of the composer. */
export function registerVimMode(pi: ExtensionAPI): KeyId {
  const key = configuredKey();
  let open = false;
  pi.registerShortcut(key, {
    description: "Vim mode: move through the conversation, search, select, and edit messages",
    handler: async (ctx) => {
      if (open || ctx.mode !== "tui") return;
      open = true;
      // permission-focus holds new permission dialogs until Vim mode closes.
      pi.events.emit("montifier:vim-mode", { open: true });
      try {
        await ctx.ui.custom<void>((tui, theme, _keys, done) =>
          vimMode(tui, theme, ctx, key, () => done()), { overlay: false });
      } finally {
        open = false;
        pi.events.emit("montifier:vim-mode", { open: false });
      }
    },
  });
  return key;
}
