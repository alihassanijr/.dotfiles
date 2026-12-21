// Each editor browses its own snapshot of the session's newest-first input history.
const HistoryLimit = 100;
type Search = { draft: string; matches: string[]; index: number };

export class HistoryCursor {
  private readonly recent: string[];
  private search?: Search;

  constructor(recent: string[]) { this.recent = recent; }

  remember(text: string): void {
    // Match Pi's setText normalization so browsing continues across tabs and CRLF in a recall.
    const value = text.trim().replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
    if (!value || /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]/u.test(value)) return;
    const existing = this.recent.indexOf(value);
    if (existing >= 0) this.recent.splice(existing, 1);
    this.recent.unshift(value);
    if (this.recent.length > HistoryLimit) this.recent.pop();
  }

  reset(): void { this.search = undefined; }

  move(text: string, older: boolean, canStartPrefix: () => boolean): string | undefined {
    if (this.search && this.search.matches[this.search.index] !== text) this.reset();
    if (!this.search) {
      if (!older || (text !== "" && !canStartPrefix())) return undefined;
      const matches = text === "" ? this.recent.slice() :
        this.recent.filter((entry) => !entry.includes("\n") && entry.startsWith(text));
      if (!matches.length) return undefined;
      this.search = { draft: text, matches, index: -1 };
    }
    const search = this.search;
    search.index = Math.min(search.index + (older ? 1 : -1), search.matches.length - 1);
    if (search.index >= 0) return search.matches[search.index];
    this.reset();
    return search.draft;
  }
}
