// Vim normal-mode keys for the transcript: counts, two-key sequences, and the command each key
// completes. Key names are Pi's (`j`, `J`, `ctrl+d`, `escape`, `pageDown`, ...); the caller turns
// terminal input into them. No Pi imports, so it runs under plain node for tests.

export type Motion =
  | "down" | "up" | "left" | "right"
  | "halfDown" | "halfUp" | "pageDown" | "pageUp"
  | "top" | "bottom" | "screenTop" | "screenMiddle" | "screenBottom"
  | "lineStart" | "lineEnd" | "firstNonBlank"
  | "wordForward" | "wordBackward" | "wordEnd"
  | "bigWordForward" | "bigWordBackward" | "bigWordEnd"
  | "nextBlock" | "previousBlock";

export type Command =
  // `count` is undefined when none was typed: `G` and `gg` treat that differently from 1.
  | { kind: "motion"; motion: Motion; count: number | undefined }
  // `/` forward, `?` backward: open the search line.
  | { kind: "search"; direction: 1 | -1 }
  // `n` repeats the last search, `N` reverses it.
  | { kind: "repeatSearch"; reverse: boolean; count: number }
  // `*` and `#` search the word under the cursor; `g*` and `g#` also match inside longer words.
  | { kind: "searchWord"; direction: 1 | -1; whole: boolean; count: number }
  // `v` and `V`: start a selection by character or by line.
  | { kind: "visual"; line: boolean }
  // `Ctrl+V`: select a block, the same columns on every row.
  | { kind: "visualBlock" }
  // `zM` and `zR` affect the box at the cursor, not the whole transcript.
  | { kind: "fold"; open: boolean }
  // `yy` copies `count` lines from the cursor down.
  | { kind: "yankLines"; count: number }
  // `u` and `Ctrl+R`: undo and redo message edits.
  | { kind: "undo"; count: number }
  | { kind: "redo"; count: number }
  | { kind: "insert" }
  | { kind: "exit" };

// Keys that complete a motion on their own.
const SingleMotions: Readonly<Record<string, Motion>> = {
  j: "down", down: "down", k: "up", up: "up", h: "left", left: "left", l: "right", right: "right",
  "ctrl+d": "halfDown", "ctrl+u": "halfUp",
  "ctrl+f": "pageDown", pageDown: "pageDown", "ctrl+b": "pageUp", pageUp: "pageUp",
  G: "bottom", H: "screenTop", M: "screenMiddle", L: "screenBottom",
  "0": "lineStart", home: "lineStart", $: "lineEnd", end: "lineEnd", "^": "firstNonBlank",
  w: "wordForward", b: "wordBackward", e: "wordEnd",
  W: "bigWordForward", B: "bigWordBackward", E: "bigWordEnd",
  J: "nextBlock", K: "previousBlock",
};

// Vim caps a count; so do we, so a held digit cannot overflow.
const MaxCount = 9999;

export class VimKeys {
  private count = "";
  private prefix: "g" | "y" | "z" | undefined;

  // What is typed but not complete yet, for the mode label: `12`, `g`, `3g`.
  get pending(): string {
    return this.count + (this.prefix ?? "");
  }

  reset(): void {
    this.count = "";
    this.prefix = undefined;
  }

  // The command `key` completes, or undefined while a sequence is still open or the key means
  // nothing here.
  press(key: string): Command | undefined {
    if (key === "escape") {
      // Escape first drops a half-typed count or prefix, as in Vim; with nothing pending it leaves.
      if (this.pending) {
        this.reset();
        return undefined;
      }
      return { kind: "exit" };
    }

    if (this.prefix === "z") {
      this.reset();
      if (key === "M" || key === "R") return { kind: "fold", open: key === "R" };
      return undefined;
    }

    if (this.prefix === "y") {
      this.prefix = undefined;
      const count = this.takeCount();
      return key === "y" ? { kind: "yankLines", count: count ?? 1 } : undefined;
    }

    if (this.prefix === "g") {
      this.prefix = undefined;
      const count = this.takeCount();
      if (key === "g") return { kind: "motion", motion: "top", count };
      if (key === "*" || key === "#") {
        return { kind: "searchWord", direction: key === "*" ? 1 : -1, whole: false,
          count: count ?? 1 };
      }
      // An unknown `g` sequence does nothing, as in Vim.
      return undefined;
    }

    if (/^[0-9]$/.test(key) && (key !== "0" || this.count)) {
      this.count = String(Math.min(MaxCount, Number(this.count + key)));
      return undefined;
    }
    if (key === "g" || key === "y" || key === "z") {
      this.prefix = key;
      return undefined;
    }

    const count = this.takeCount();
    const motion = SingleMotions[key];
    if (motion) return { kind: "motion", motion, count };
    switch (key) {
      case "/": return { kind: "search", direction: 1 };
      case "?": return { kind: "search", direction: -1 };
      case "n": return { kind: "repeatSearch", reverse: false, count: count ?? 1 };
      case "N": return { kind: "repeatSearch", reverse: true, count: count ?? 1 };
      case "*": return { kind: "searchWord", direction: 1, whole: true, count: count ?? 1 };
      case "#": return { kind: "searchWord", direction: -1, whole: true, count: count ?? 1 };
      case "v": return { kind: "visual", line: false };
      case "V": return { kind: "visual", line: true };
      case "ctrl+v": return { kind: "visualBlock" };
      case "Y": return { kind: "yankLines", count: count ?? 1 };
      case "u": return { kind: "undo", count: count ?? 1 };
      case "ctrl+r": return { kind: "redo", count: count ?? 1 };
      case "i": return { kind: "insert" };
      case "q": return { kind: "exit" };
    }
    return undefined;
  }

  private takeCount(): number | undefined {
    const count = this.count ? Number(this.count) : undefined;
    this.count = "";
    return count;
  }
}
