// Editing a user message or an answer from Vim mode, always on the user's keys, never the model's.
// Each save appends Pi's own `context_edit` entry: later requests send the new text, the session
// file keeps the original. Montifier shows the edited text in the transcript. The undo history
// lives in a file beside the session file.
import * as fs from "node:fs";
import {
  AssistantMessageComponent, type ExtensionContext, UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import {
  appendContextEdit, lastMessageOf, messageIdOf, setUserText, userTextOf,
} from "./compat.ts";
import {
  type Content, contentText, type EditRecord, EditHistory, replaceText,
} from "./content.ts";

export interface EditTarget {
  id: string;
  role: "user" | "assistant";
  component: Component;
}

interface MessageEntry {
  id: string;
  type: "message";
  message: { role: string; content: Content };
}

function isMessageEntry(entry: unknown): entry is MessageEntry {
  if (!entry || typeof entry !== "object") return false;
  const { type, message } = entry as { type?: unknown; message?: { content?: unknown } };
  return type === "message" && !!message && (typeof message.content === "string" ||
    Array.isArray(message.content));
}

export class MessageEdits {
  private history: EditHistory | undefined;
  // Latest edit per message on the branch, rebuilt when the branch moves on.
  private latest = new Map<string, Content | null>();
  private latestLeaf: string | null | undefined;

  constructor(private readonly ctx: ExtensionContext) {}

  private historyFile(): string | undefined {
    const file = this.ctx.sessionManager.getSessionFile();
    return file ? `${file}.vim-edits.json` : undefined;
  }

  private loadHistory(): EditHistory {
    if (this.history) return this.history;
    const file = this.historyFile();
    try {
      this.history = new EditHistory(file ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined);
    } catch {
      // No history yet, or an unreadable one: start empty.
      this.history = new EditHistory();
    }
    return this.history;
  }

  private saveHistory(): void {
    const file = this.historyFile();
    if (!file || !this.history) return;
    try {
      fs.writeFileSync(file, `${JSON.stringify(this.history)}\n`, { mode: 0o600 });
    } catch {
      // The edit itself is in the session; only undo across restarts is lost.
    }
  }

  private branch(): unknown[] {
    return this.ctx.sessionManager.getBranch() as unknown[];
  }

  private edits(): Map<string, Content | null> {
    const leaf = this.ctx.sessionManager.getLeafId();
    if (leaf === this.latestLeaf) return this.latest;
    this.latest = new Map();
    for (const entry of this.branch()) {
      const edit = entry as { type?: unknown; targetId?: unknown; replacement?: unknown };
      if (edit.type !== "context_edit" || typeof edit.targetId !== "string") continue;
      const replacement = edit.replacement as { content?: Content } | null;
      this.latest.set(edit.targetId, replacement === null ? null : replacement?.content ?? null);
    }
    this.latestLeaf = leaf;
    return this.latest;
  }

  private entry(id: string): MessageEntry | undefined {
    return this.branch().find((entry): entry is MessageEntry =>
      isMessageEntry(entry) && entry.id === id);
  }

  // What the model sees of a message now: its latest edit, or the original.
  private current(id: string): Content | undefined {
    const edited = this.edits().get(id);
    if (edited === null) return undefined;
    return edited ?? this.entry(id)?.message.content;
  }

  // The entry of a message shown live, which has no `messageId` yet: the answer whose message
  // object it shows, or the latest user message with its text.
  private liveId(component: Component, role: "user" | "assistant"): string | undefined {
    const entries = this.branch().filter(isMessageEntry).reverse();
    if (role === "assistant") {
      const message = lastMessageOf(component);
      return entries.find((entry) => entry.message === message)?.id;
    }
    const text = userTextOf(component);
    return entries.find((entry) => entry.message.role === "user" &&
      contentText(entry.message.content) === text)?.id;
  }

  // The message behind a transcript block, when it is a user message or an answer on this branch
  // that has not been dropped from the context.
  target(component: Component): EditTarget | undefined {
    const role = component instanceof UserMessageComponent ? "user" :
      component instanceof AssistantMessageComponent ? "assistant" : undefined;
    const id = role && (messageIdOf(component) ?? this.liveId(component, role));
    if (!role || !id) return undefined;
    const entry = this.entry(id);
    if (!entry || entry.message.role !== role || this.current(id) === undefined) return undefined;
    return { id, role, component };
  }

  text(target: EditTarget): string {
    return contentText(this.current(target.id) ?? "");
  }

  // Saves new text for the message. Returns what went wrong, or undefined.
  save(target: EditTarget, text: string): string | undefined {
    const before = this.current(target.id);
    if (before === undefined) return "That message is no longer in the conversation.";
    const after = replaceText(before, text);
    const error = this.apply(target.id, after);
    if (error) return error;
    this.loadHistory().record({ targetId: target.id, before, after });
    this.saveHistory();
    return undefined;
  }

  // Undo (or redo) the latest edit. Returns a status line.
  step(direction: "undo" | "redo", count: number): string {
    const history = this.loadHistory();
    let done = 0;
    for (; done < count; done++) {
      const edit = direction === "undo" ? history.takeUndo() : history.takeRedo();
      if (!edit) break;
      const error = this.entry(edit.targetId) ?
        this.apply(edit.targetId, direction === "undo" ? edit.before : edit.after) :
        "That edit belongs to another branch.";
      if (error) {
        if (direction === "undo") history.restoreUndo();
        else history.restoreRedo();
        this.saveHistory();
        return error;
      }
    }
    this.saveHistory();
    if (!done) return direction === "undo" ? "Already at oldest change" : "Already at newest change";
    return `${done} ${done === 1 ? "change" : "changes"} ${direction === "undo" ? "undone" : "redone"}`;
  }

  private apply(id: string, content: Content): string | undefined {
    if (!this.ctx.isIdle()) return "Wait until the current response finishes.";
    const entryId = appendContextEdit(this.ctx, id, content);
    if (!entryId) return "This Pi version does not let extensions edit messages.";
    this.edits().set(id, content);
    this.latestLeaf = this.ctx.sessionManager.getLeafId();
    return undefined;
  }

  // Show a message's latest edit in its transcript component; a no-op for anything else.
  display(component: Component, knownId?: string): boolean {
    const id = knownId ?? messageIdOf(component);
    const content = id === undefined ? undefined : this.edits().get(id);
    if (!id || !content) return false;
    let shown = false;
    if (component instanceof UserMessageComponent) {
      shown = setUserText(component, contentText(content));
    } else if (component instanceof AssistantMessageComponent) {
      const entry = this.entry(id);
      if (entry?.message.role === "assistant") {
        component.updateContent({ ...entry.message, content } as never);
        shown = true;
      }
    }
    return shown;
  }
}

// The edits of the session on screen, for Vim mode and the transcript styling.
let active: MessageEdits | undefined;

export function activeEdits(): MessageEdits | undefined {
  return active;
}

export function setActiveEdits(edits: MessageEdits | undefined): void {
  active = edits;
}

export type { EditRecord };
