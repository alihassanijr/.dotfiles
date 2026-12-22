// A passive overlay on the footer's TUI, not a second footer or a long-lived input dialog.
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  backgroundAnsi, isKeyRelease, matchesKey, type OverlayHandle, type OverlayOptions,
  replaceControlCharacters, stripTerminalSequences, truncateToWidth, visibleWidth, wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { memoryReport, tilde } from "../../shared/memory-report.ts";
import { clipLeft, frame, paint } from "../../shared/review-panel/panel.ts";
import { extensionColor } from "../../shared/theme.ts";
import type { FooterView } from "../montifier-footer/index.ts";
import type { Observation } from "../montifier-gpt-therapy/diagnostics.ts";
import { regularTranscriptArea, transcriptView } from "../montifier/vim/compat.ts";
import { cycle, panelCatalog, type PanelMode, refreshTime, toggle } from "./panel.ts";

const Width = 46;
const LabelWidth = 9;

function shortcutHintEnabled(): boolean {
  try {
    const file = new URL("./config.json", import.meta.url);
    return JSON.parse(readFileSync(file, "utf8")).showShortcutHint !== false;
  } catch {
    // Without a readable config, keep the shortcut discoverable.
    return true;
  }
}

function plain(text: string): string {
  return replaceControlCharacters(stripTerminalSequences(text)).replace(/\s+/g, " ").trim();
}

// The frame reserves a corner, a rule and a space at each end of its label. Use text stars
// so they take the border's white foreground instead of an emoji font's yellow fill.
function starred(caption: string, width: number): string {
  const middle = caption ? ` ${caption} ` : "";
  const room = width - 6 - visibleWidth(middle);
  for (const stars of ["★ ★ ★", "★"]) {
    const rules = room - 2 * visibleWidth(stars) - 2;
    if (rules < 2) continue;
    const left = "─".repeat(Math.floor(rules / 2));
    const right = "─".repeat(Math.ceil(rules / 2));
    return `${stars} ${left}${middle}${right} ${stars}`;
  }
  return caption;
}

function draw(view: FooterView, width: number, height: number, detailed: boolean,
  catalog: ReturnType<typeof panelCatalog>, showShortcutHint: boolean, therapy?: Observation): string[] {
  const { theme, usage } = view;
  // Never draw over the composer, a permission dialog or the file preview above it.
  if (width < 22 || height < 5) return [];
  const memory = memoryReport();
  const color = (role: string, fallback: keyof typeof theme.colors) =>
    extensionColor(theme, `montifier-panel.${role}`, fallback);
  const title = color("title", "accent");
  const stripe = color("stripe", "border");
  const label = color("label", "muted");
  const value = color("value", "text");
  const pin = color("pin", "success");
  const size = color("size", "accent");
  const rows: string[] = [];
  const inner = width - 4;
  const room = inner - LabelWidth;

  const section = (name: string) => {
    const heading = ` ${name} `;
    const remaining = Math.max(0, inner - visibleWidth(heading) - 2);
    rows.push(theme.style("━━", { fg: stripe }) + theme.style(heading, { fg: title, bold: true }) +
      theme.style("━".repeat(remaining), { fg: stripe }));
  };
  const field = (name: string, text: string, maxLines = 1) => {
    const wrapped = wrapTextWithAnsi(text, room);
    for (const [index, line] of wrapped.slice(0, maxLines).entries()) {
      const caption = (index ? "" : name).padEnd(LabelWidth);
      const more = index === maxLines - 1 && wrapped.length > maxLines;
      rows.push(theme.style(caption, { fg: label, bold: true }) +
        (more ? truncateToWidth(line, room - 1, "") + "…" : line));
    }
  };
  const tail = (text: string) => theme.style(clipLeft(plain(text), room), { fg: value });
  if (detailed && therapy?.mismatchedModel) {
    rows.push(theme.style(`MODEL ID MISMATCH: ${plain(therapy.mismatchedModel)}`, {
      fg: "error", bold: true,
    }));
  }
  field("Path", tail(tilde(view.cwd)));
  field("Branch", view.branch ? tail(view.branch) : theme.fg("dim", "—"));

  // On short panes give the fields priority over the stripe and wrapped continuations.
  if (height >= 8) section("Session");
  const compact = height < (detailed ? 15 : 11);
  const projects = memory?.projects.map((name) => {
    const pinned = memory.pins.includes(name);
    return theme.style(plain(name), { fg: pinned ? pin : value, bold: pinned });
  });
  field("Memory", projects?.join(", ") || theme.fg("dim", memory ? "none" : "unavailable"),
    compact ? 1 : detailed ? 4 : 2);
  const skills = memory?.skills.map(plain).join(", ") || "—";
  field("Skills", theme.style(skills, { fg: value }), compact ? 1 : 2);
  const status = view.mcp && plain(view.mcp).replace(/^🔌\s*MCP:\s*/, "");
  const tools = catalog.read(status);
  const summary = tools.length === 1 ? "1 server with tools" : `${tools.length} servers with tools`;
  field("MCP", theme.style(status || summary, { fg: value }), compact ? 1 : 2);

  if (detailed) {
    const tokens = usage?.tokens == null ? "unknown" : usage.tokens.toLocaleString();
    const limit = usage?.contextWindow?.toLocaleString();
    field("Context", limit ? `${tokens} / ${limit} tokens` : tokens);
    field("Refresh", refreshTime(memory?.refreshedAt), 2);
    if (tools.length) field("Catalog", tools.map(plain).join(", "), 3);

    if (therapy) {
      const reported = therapy.finishedAs ?? therapy.startedAs;
      section(`OpenAI: ${plain(therapy.errorCode ?? therapy.outcome)}`);
      field("Request", plain(therapy.requested));
      field("Reported", reported ? plain(reported) : "unknown");
      field("Effort", `${plain(therapy.effort)}, verbosity: ${plain(therapy.verbosity)}`);
      field("Thinking", `${therapy.reasoningTokens ?? "unknown"} tokens`);
    }

    if (memory?.notes.length) {
      section("Inlined notes");
      const available = height - 2 - rows.length;
      const omitted = Math.max(0, memory.notes.length - available);
      const count = Math.max(0, available - (omitted ? 1 : 0));
      for (const note of memory.notes.slice(0, count)) {
        const bytes = `${note.bytes.toLocaleString()} B`;
        const cells = inner - visibleWidth(bytes) - 1;
        rows.push(truncateToWidth(plain(note.title), cells, "…", true) + " " +
          theme.style(bytes, { fg: size }));
      }
      if (omitted) rows.push(theme.fg("dim", `+ ${memory.notes.length - count} more`));
    }
  }

  const bg = backgroundAnsi(color("bg", "customMessageBg"), theme.getColorMode());
  const hint = detailed ? "Ctrl+L hide" : "Ctrl+L details";
  const lines = frame(theme, {
    width, border: color("border", "border"),
    title: theme.style(starred("Montifier", width), { fg: title, bold: true }),
    footer: theme.style(starred(showShortcutHint ? hint : "", width), { fg: label }),
    rows: rows.slice(0, height - 2).map((line) => " " + truncateToWidth(line, inner)),
  });
  return lines.map((line) => paint(line, bg));
}

export default function montifierPanel(pi: ExtensionAPI): void {
  const showShortcutHint = shortcutHintEnabled();
  let mode: PanelMode = "brief";
  let vim = false;
  let view: FooterView | undefined;
  let therapy: Observation | undefined;
  let overlay: OverlayHandle | undefined;
  let unsubscribe: (() => void) | undefined;
  const catalog = panelCatalog(() => pi.getAllTools());

  function remove(): void {
    overlay?.hide();
    overlay = undefined;
  }

  function update(): void {
    // Pi refuses to switch renderers even for a hidden overlay still on the stack.
    if (!view || mode === "off" || mode === "hidden" || vim) return remove();
    const mounted = view;
    const { tui } = mounted;
    // Both views share the local catalog. Recount immediately on opening or switching views.
    catalog.invalidate();
    if (!overlay) {
      const options: OverlayOptions = {
        anchor: "top-right", margin: { right: 1 }, width: Width, nonCapturing: true,
      };
      overlay = tui.showOverlay({
        render: (width) => {
          const area = tui.mode === "regular" ? regularTranscriptArea(tui) : undefined;
          options.row = area?.row ?? 0;
          const height = area?.height ?? transcriptView(tui)?.viewportHeight ?? 0;
          return draw(mounted, width, height, mode === "detailed", catalog, showShortcutHint, therapy);
        },
        invalidate: catalog.invalidate,
      }, options);
    }
    tui.requestRender();
  }

  pi.events.on("montifier:footer", (data) => {
    remove();
    view = data as FooterView | undefined;
    update();
  });
  pi.events.on("montifier:therapy", (data) => {
    therapy = data as Observation | undefined;
    if (mode === "detailed" && !vim) view?.tui.requestRender();
  });
  pi.events.on("montifier:vim-mode", (data) => {
    vim = (data as { open: boolean }).open;
    update();
  });
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // Brief can open before Pi finishes its initial MCP discovery. Recount once it settles.
    const pending = pi.getPendingNamespaces().filter(({ namespace }) =>
      namespace.name.startsWith("mcp__"));
    if (pending.length) {
      void Promise.allSettled(pending.map(({ ready }) => ready)).then(() => {
        if (!view || vim || mode === "off" || mode === "hidden") return;
        catalog.invalidate();
        view.tui.requestRender();
      });
    }
    // A composer shortcut alone can't hide the panel while a dialog owns keyboard focus.
    unsubscribe = ctx.ui.onTerminalInput((data) => {
      if (!view || mode === "off" || vim) return;
      if (isKeyRelease(data) || !matchesKey(data, "ctrl+l")) return;
      mode = cycle(mode);
      update();
      return { consume: true };
    });
  });
  pi.on("session_shutdown", () => {
    unsubscribe?.();
    remove();
    view = undefined;
    therapy = undefined;
    mode = "brief";
    vim = false;
  });
  pi.registerCommand("montifier-panel", {
    description: "Turn the Montifier panel and Ctrl+L on or off",
    handler: async (_args, ctx) => {
      if (!view) {
        ctx.ui.notify("The panel needs montifier-footer in the terminal UI.", "warning");
        return;
      }
      mode = toggle(mode);
      update();
      ctx.ui.notify(`Montifier panel ${mode === "off" ? "off" : "on"}`, "info");
    },
  });
}
