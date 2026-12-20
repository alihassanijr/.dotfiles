// Skills used on this branch, apart from the ones the memory extension puts in the prompt.
// Replay on startup and tree navigation; otherwise inspect only the message just finished.
interface Message {
  role: string;
  content?: unknown;
  toolName?: string;
  toolCallId?: string;
  isError?: boolean;
}

export class SkillUsage {
  readonly names = new Set<string>();
  private readonly reads = new Map<string, string>();

  observe(message: Message): void {
    if (message.role === "toolResult" && message.toolCallId) {
      const name = this.reads.get(message.toolCallId);
      this.reads.delete(message.toolCallId);
      if (name && message.toolName === "read" && message.isError === false) this.names.add(name);
      return;
    }

    if (message.role === "user") {
      const text = typeof message.content === "string" ? message.content :
        Array.isArray(message.content) ? message.content.find((part) => part.type === "text")?.text :
          undefined;
      // Pi expands /skill:<name> into a skill block before storing the message.
      const name = typeof text === "string" ? /^<skill name="([^"]+)" location="/.exec(text)?.[1] :
        undefined;
      if (name) this.names.add(name);
      return;
    }

    if (message.role !== "assistant" || !Array.isArray(message.content)) return;
    for (const part of message.content) {
      if (part.type !== "toolCall" || part.name !== "read" || typeof part.id !== "string") continue;
      const file = part.arguments?.path ?? part.arguments?.file_path;
      const name = typeof file === "string" ? /([^/]+)\/SKILL\.md$/.exec(file)?.[1] : undefined;
      if (name) this.reads.set(part.id, name);
    }
  }
}
