import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  isKeyRelease, isKeyRepeat, matchesKey, parseKey, truncateToWidth,
} from "@earendil-works/pi-tui";
import { type Change, reviewDiff } from "../../shared/review-panel/diff.ts";
import { extensionColor } from "../../shared/theme.ts";
import { plain, reviewRows, wrapReview } from "../../shared/review-panel/panel.ts";
import type { Decision, Preview } from "./approval.ts";
import { PreviewNavigation } from "./navigation.ts";

const Labels = { no: "No", once: "Yes", session: "Allow session" };

export async function showPreview(ctx: ExtensionContext, preview: Preview,
  signal: AbortSignal): Promise<Decision> {
  if (!ctx.hasUI || signal.aborted) return "no";
  const { question, allowSession } = preview;
  const target = plain(preview.target).replaceAll("\n", " ");
  const note = { label: "Note", path: preview.note.file };
  const index = { label: "Index", path: preview.index.file };
  const nav = new PreviewNavigation(allowSession);
  if (ctx.mode !== "tui") {
    // RPC has no custom components. Keep the same choices, with No first.
    const text = [question, target, plain(note.path), plain(preview.note.after),
      plain(index.path), plain(preview.index.after)].join("\n");
    const answer = await ctx.ui.select(text,
      nav.choices.map((choice) => Labels[choice]), { signal, blockedKind: "permission" });
    return nav.choices.find((choice) => Labels[choice] === answer) ?? "no";
  }

  return ctx.ui.custom<Decision>((tui, theme, _bindings, done) => {
    function page(change: Change) {
      let diff: string | undefined;
      try {
        diff = reviewDiff(change);
      } catch {
        // A formatting failure must leave the complete proposed text available for review.
      }
      return { diff, text: plain(change.after) };
    }
    const notePage = page(preview.note);
    const indexPage = page(preview.index);
    let current = notePage;
    let showDiff = !!current.diff;
    let lines: string[] = [];
    let lastWidth = 0;
    let lastHeight = 0;
    let lastColumns = 0;
    let displayed = -1;
    const abort = () => done("no");
    signal.addEventListener("abort", abort, { once: true });
    const panel = {
      capturesViewportInput: true,
      render(width: number) {
        const height = tui.terminal.rows;
        if (width !== lastWidth || height !== lastHeight) nav.selected = 0;
        if (width !== lastWidth && width >= 32) {
          lines = wrapReview(showDiff && current.diff ? current.diff : current.text, width);
        }
        lastWidth = width;
        lastHeight = height;
        lastColumns = tui.terminal.columns;
        const buttons = nav.choices.map((choice, index) => {
          const long = choice === "session" && width >= 42;
          const label = `[${long ? "Allow for this session" : Labels[choice]}]`;
          return index === nav.selected ? theme.inverse(theme.bold(`>${label}`)) : ` ${label}`;
        });
        const onNote = current === notePage;
        const help = width >= 66 ? " ←→ choose · Enter confirm · Esc deny" : " ←→ Enter Esc";
        const toggle = current.diff ? (showDiff ? " Tab:full" : " Tab:diff") : "";
        const keys = help + (onNote ? " i:index" : " i:note") + toggle;
        const hint = extensionColor(theme, "review.hint", "muted");
        const rows = reviewRows(theme, nav, width, height, {
          title: `${question} · ${onNote ? "Note" : "Index"}`,
          target,
          locations: onNote ? [note, index] : [index, note],
          body: lines,
          hint: "j/k ↑↓ scroll",
          controls: [buttons.join(" "), theme.style(keys, { fg: hint })],
        });
        displayed = nav.selected;
        return rows.length ? rows : [truncateToWidth("Esc: deny · enlarge pane", width)];
      },
      handleInput(data: string) {
        if (isKeyRelease(data)) return;
        if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) return abort();
        if (lastHeight !== tui.terminal.rows || lastColumns !== tui.terminal.columns ||
            !lastWidth || !nav.visible) return;
        const switchFile = matchesKey(data, "i");
        if (switchFile || (current.diff && matchesKey(data, "tab"))) {
          if (switchFile) current = current === notePage ? indexPage : notePage;
          showDiff = switchFile ? !!current.diff : !showDiff;
          nav.top = 0;
          lastWidth = 0;
          tui.requestRender();
          return;
        }
        const key = matchesKey(data, "enter") ? "enter" : parseKey(data);
        // Don't accept a new choice before the user has seen it highlighted.
        if (key === "enter" && displayed !== nav.selected) return;
        if (!key || (isKeyRepeat(data) && ["enter", "left", "right"].includes(key))) return;
        const decision = nav.key(key);
        if (decision) done(decision);
        else tui.requestRender();
      },
      invalidate() { lastWidth = 0; },
      dispose() {
        signal.removeEventListener("abort", abort);
        abort(); // Also settle a dialog removed by UI teardown rather than by a key.
      },
    };
    return {
      ...panel,
      render(width) {
        try {
          return panel.render(width);
        } catch {
          // A failed render must not crash Pi or leave an invisible Yes selected.
          nav.resize(0, 0, 0);
          lastWidth = 0;
          return ["Cannot show review. Esc: deny".slice(0, width)];
        }
      },
    };
  }, {
    overlay: false,
    blocked: { kind: "permission", message: question },
  });
}
