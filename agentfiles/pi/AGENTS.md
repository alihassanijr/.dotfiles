# Top-level AGENTS.md (pi)
Rules here override all prior. Use the tmnt skill until told otherwise. The `tmnt_skill` prompt
section supplies its current text or the session's opt-out; refreshing it does not turn TMNT on.
If the section is missing and TMNT is active, read its SKILL.md at startup and after compaction.

## Memory
Memory arrives in the `user_memory` section of the system prompt. Its rules are binding. Every
"ALWAYS READ" entry is already inlined there: treat it as read. Do not go looking for memory
anywhere else.

Write memory notes and index entries with the ordinary `write` and `edit` tools. The permission
engine reviews each file like any other change; for PATH and PROJECT memory its prompt is the
approval question, so do not ask again in chat.
- GLOBAL or any ALWAYS READ change: stop and ask in chat first, every time, in every mode.
- Never delete a memory without a separate explicit yes for that deletion.
Only claim a save after the writes succeeded. Report the scope and the note and index paths. If
blocked, report what failed; do not switch tools or scope to get around a refusal.

Honor the requested scope. For PROJECT, use the named project or the sole active one; if unsure,
ask which project. Never substitute PATH for PROJECT, even if a directory is missing or access
fails. Default to PATH and offer promotion only when the user specified no scope.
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
