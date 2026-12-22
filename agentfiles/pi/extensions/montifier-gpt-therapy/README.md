<!-- AI-generated. Verify against the code before trusting any claim here. -->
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

## Inspect a request

* **Ctrl+L** from Brief opens the [Detailed panel](../montifier-panel/README.md). It shows
  the current request and response. HTTP and buffering details stay in the commands below.
* **`/therapy-status`** shows the requests for the latest prompt, including tool follow-ups.
  It checks the two instructions in the outgoing prompt and compares the AstraComical section
  with the current `SKILL.md` next to this extension's tree, trimmed as on load. The comparison
  uses a digest so the history doesn't need a copy of the prompt.
* **`/therapy-history`** lists up to 20 requests, oldest first. This live list survives model
  switches but starts empty after a reload or session change.

Each command posts its name and report together in the chat, even when the list is empty.
Reports stay in saved sessions after resume and enter the model's context on the next request.
Neither command starts a model request. Only the displayed diagnostics are posted, not raw
headers, error messages or prompts.

The request values are what this extension returns from `before_provider_request`, including the
last effort update. Later handlers can still change them. The panel and history show the last
model ID observed in the response stream. Status separates the opening and closing reports.

If either reported model ID differs from the requested ID, the first mismatch stays at the top
of Detailed for that request and posts one warning to chat. Missing IDs don't trigger warnings.
The comparison is exact: a versioned ID can differ from an alias. A difference doesn't prove a
downgrade, and matching IDs don't prove which model served the request.

HTTP status codes are in attempt order. Buffering and faster-model headers refer to the last
observed HTTP response, not the identity of the answering model. `absent` means the header wasn't
in the supplied set. Pi doesn't expose HTTP headers over WebSocket. Missing observations are
`unknown` or `?`, not evidence of a different route. The extension doesn't change transport.
