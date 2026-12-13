# Top-level AGENTS.md (pi)
Rules here override all prior. Use the tmnt skill until told otherwise. The `tmnt_skill` prompt
section supplies its current text or the session's opt-out; refreshing it does not turn TMNT on.
If the section is missing and TMNT is active, read its SKILL.md at startup and after compaction.

## Memory
Memory arrives in the `user_memory` section of the system prompt. Its rules are binding. Every
"ALWAYS READ" entry is already inlined there: treat it as read. Do not go looking for memory
anywhere else.

Use `save_memory` for every note creation or update. Its preview is the approval question;
do not ask again in chat. File-access permissions are not memory consent.
- GLOBAL or any ALWAYS READ change: require a fresh explicit yes every time, in every mode.
- Ordinary PROJECT: ask unless the user granted that project for this session.
- Ordinary PATH: ask unless granted for this session or running in auto-run.
- Never delete a memory without a separate explicit yes for that deletion.
Only claim a save after verification. Report the scope and both returned paths. If blocked,
report what failed; do not switch tools or scope to get around a refusal.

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
