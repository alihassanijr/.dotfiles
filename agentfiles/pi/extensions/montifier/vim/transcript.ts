// The transcript as Vim mode reads and paints it: Pi's document container renders every
// transcript row, and this wrapper keeps those rows, their plain text, and the message blocks,
// and lets Vim mode paint its cursor, matches and selection over them. Public Pi API only.
import {
  AssistantMessageComponent, ToolExecutionComponent, UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import {
  type Component, type Container, getKeybindings, type OverlayHandle, type OverlayOptions,
  ScrollView, stripTerminalSequences, type TUI,
} from "@earendil-works/pi-tui";
import { foldBox, ZoneMarkers } from "../blocks.ts";
import { regularTranscriptArea, transcriptView } from "./compat.ts";
import { blankFrame } from "./content.ts";
import type { Block, TextDocument } from "./motion.ts";

export type BlockKind = "user" | "assistant" | "tool" | "other";

export interface TranscriptBlock extends Block {
  // Unlike the first row with text, this includes Pi's leading spacer and any empty border.
  top: number;
  kind: BlockKind;
  component: Component;
}

// Fullscreen paints the document; regular mode paints a slice starting at `offset`.
export type Painter = (rows: readonly string[], width: number, offset: number) => readonly string[];

// Plain text cached per rendered row; a long transcript re-renders the same rows many times.
const PlainCacheLimit = 20_000;

// Image protocols carry no text to search or select (kitty, iTerm2, and Pi's placeholder).
export function isImageRow(row: string): boolean {
  return row.includes("\x1b_G") || row.includes("\x1b]1337;File=") || row.includes("\u{10eeee}");
}

function kindOf(component: Component): BlockKind {
  if (component instanceof UserMessageComponent) return "user";
  if (component instanceof AssistantMessageComponent) return "assistant";
  if (component instanceof ToolExecutionComponent) return "tool";
  return "other";
}

export class Transcript implements TextDocument {
  painter: Painter | undefined;
  private regular?: { view: ScrollView; overlay: OverlayHandle };
  private rows: readonly string[] = [];
  private renderWidth = 0;
  private readonly plain = new Map<string, string>();

  constructor(readonly document: Container, readonly chat: Container) {}

  get lines(): readonly string[] {
    return this.rows;
  }

  get width(): number {
    return this.renderWidth;
  }

  get lineCount(): number {
    return Math.max(1, this.rows.length);
  }

  text(row: number): string {
    const raw = this.rows[row];
    if (raw === undefined || isImageRow(raw)) return "";
    let text = this.plain.get(raw);
    if (text === undefined) {
      if (this.plain.size >= PlainCacheLimit) this.plain.clear();
      text = blankFrame(stripTerminalSequences(raw)).trimEnd();
      this.plain.set(raw, text);
    }
    return text;
  }

  // Called with what the document rendered; what it returns is what Pi lays out.
  render(rows: readonly string[], width: number): readonly string[] {
    this.rows = rows;
    this.renderWidth = width;
    return this.painter && !this.regular ? this.painter(rows, width, 0) : rows;
  }

  // Regular mode has terminal scrollback, not a scrollable layout. Let Pi's ScrollView track
  // the position, but paint only the visible slice over the live document. Never put cursor
  // or selection highlights into the rows Pi writes to scrollback.
  openView(tui: TUI): ScrollView | undefined {
    if (tui.mode !== "regular") return transcriptView(tui);
    if (this.regular) return this.regular.view;
    const area = regularTranscriptArea(tui);
    if (!area) return;

    const view = new ScrollView(this.document, { follow: "end" });
    const redraw = () => tui.requestRender();
    view.updateLayout(this.rows.length, Math.max(1, area.height), redraw);
    const options: OverlayOptions = { anchor: "top-left", width: "100%", nonCapturing: true };
    const overlay = tui.showOverlay({
      invalidate() {},
      render: (width) => {
        const visible = regularTranscriptArea(tui);
        if (!visible?.height || width !== this.renderWidth) return [];
        options.row = visible.row;
        view.updateLayout(this.rows.length, visible.height, redraw);
        const top = view.scrollTop;
        // Pi strips prompt markers before overlay composition. Don't replay those markers
        // or inline image transmissions when browsing old rows.
        const rows = this.rows.slice(top, top + visible.height).map((line) =>
          isImageRow(line) ? "" : line.replace(ZoneMarkers, ""));
        return this.painter ? this.painter(rows, width, top) : rows;
      },
    }, options);
    this.regular = { view, overlay };
    return view;
  }

  closeRegularView(): void {
    this.regular?.overlay.hide();
    this.regular = undefined;
  }

  // Use the same page bindings and four-row overlap as Pi's fullscreen transcript.
  page(tui: TUI, data: string): boolean {
    const keys = getKeybindings();
    const up = keys.matches(data, "tui.altScreen.pageUp");
    if (!up && !keys.matches(data, "tui.altScreen.pageDown")) return false;
    const view = this.openView(tui);
    if (!view) return false;
    view.scrollBy((up ? -1 : 1) * Math.max(1, view.viewportHeight - 4));
    if (view.isFollowingEnd) this.closeRegularView();
    return true;
  }

  // Each chat item with visible text, in transcript rows. `row` is its first row with text, so a
  // box's empty top border is skipped and a tool's title row is not.
  blocks(): TranscriptBlock[] {
    const width = this.renderWidth;
    if (width <= 0) return [];
    let offset = 0;
    for (const child of this.document.children) {
      if (child === this.chat) break;
      offset += child.render(width).length;
    }
    const blocks: TranscriptBlock[] = [];
    for (const item of this.chat.children) {
      const height = item.render(width).length;
      const end = offset + height;
      let row = offset;
      while (row < end && this.text(row).trim() === "") row++;
      if (row < end) blocks.push({ top: offset, row, end, kind: kindOf(item), component: item });
      offset = end;
    }
    return blocks;
  }

  fold(row: number, open: boolean): number | undefined {
    const block = this.blocks().find((item) => row >= item.top && row < item.end);
    if (!block) return undefined;
    const header = foldBox(block.component, row - block.top, open);
    return header === undefined ? undefined : block.top + header;
  }

  blockAt(row: number): TranscriptBlock | undefined {
    return this.blocks().find((block) => row >= block.row && row < block.end);
  }
}

// Vim mode finds the transcript of the session on screen here.
let active: Transcript | undefined;

export function activeTranscript(): Transcript | undefined {
  return active;
}

// Route the document's rendering through a Transcript. Returns the undo.
export function attachTranscript(document: Container, chat: Container): () => void {
  const transcript = new Transcript(document, chat);
  const native = document.render;
  const wrapped = (width: number): readonly string[] =>
    transcript.render(native.call(document, width), width);
  document.render = wrapped;
  active = transcript;
  return () => {
    transcript.closeRegularView();
    if (document.render === wrapped) document.render = native;
    if (active === transcript) active = undefined;
  };
}
