# Top-level AGENTS.md (pi)
Rules here override all prior. Use the tmnt skill until told otherwise. The `tmnt_skill` prompt
section supplies its current text or the session's opt-out; refreshing it does not turn TMNT on.
If the section is missing and TMNT is active, read its SKILL.md at startup and after compaction.

## Memory
Memory arrives in the `user_memory` section of the system prompt. Its rules are binding. Every
"ALWAYS READ" entry is already inlined there: treat it as read. Do not go looking for memory
anywhere else.

**NEVER write, edit, or create a GLOBAL or PROJECT memory without asking the user explicitly first
and getting a yes.** Default for any new memory: PATH scope (the directory `user_memory` names),
then ask the user whether to promote it.
This applies to every session, every mode, every "small fix". No exceptions.

## General rules
- Use the `grep`, `find`, `ls` tools, not bash, to browse files.
- **ALWAYS** ask + confirm before touch sensitive files, keys, etc.
- **NEVER** start other agents, background jobs, or long-running processes without permission.
  ALWAYS ask first.
- Environment, git, style, tool-call rules: see memories. Never assume; ask.

## Making changes
Never change or fix things not explicitly asked. Flag to user first.
Break changes to tiny diffs for easy review, unless told otherwise.
Naming, formatting, comments: see Style memory.
