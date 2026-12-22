# Montifier GPT therapy

For `openai` and `openai-codex`, replace two lines in Pi's outgoing prompt: ask before
reading an unrequested skill, and keep enough detail for an accurate answer. Skill discovery
stays available. This is guidance, not a permission check.

The extension edits the `skills` and `rules` sections in `context_with_system`, including
changes later in the conversation. Switching providers leaves the original transcript intact.
Check the wording against Pi's `formatSkillsForPrompt` and `buildRules` when upgrading Pi.

`openaiVerbosity` in [config.json](config.json) sets `text.verbosity` on both providers'
Responses requests. Choose `low`, `medium` (default here) or `high`, then `/reload`.
This does not change reasoning effort.

[AstraComical](../../skills/astra-comical/SKILL.md) is loaded separately by
[three-level-memory](../three-level-memory/README.md#auto-loaded-skills), by model name or ID.
