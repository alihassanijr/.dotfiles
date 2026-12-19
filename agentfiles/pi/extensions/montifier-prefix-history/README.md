# Prefix history

At the end of a single unwrapped line, press Up to recall the newest history entry starting
with that text, including slash-command arguments. Up again finds an older match; Down walks
forward and then restores the original draft. With an empty draft, Up starts at the newest input,
including multiline prompts. Recall never submits the text.

Try this in a scratch session with the memory extension enabled:

1. Submit `/project dotfiles tooling`, `/project dotfiles`, then `/memory`.
2. Type `/pro`. Even with slash autocomplete open, one Up should restore `/project dotfiles`.
3. Another Up should restore `/project dotfiles tooling`. Down twice should restore `/pro`.
4. Type a few letters and delete everything. Up should restore `/memory`; Down should return
   to blank. An empty draft is an unfiltered search, not a failed prefix match.
5. In a session with several user messages, press Ctrl+R or run `/history-search`.
   Up to eight matching prompts should be visible at once if the terminal has room. Type to
   filter, use Up/Down to select an older prompt, then Enter to restore it without sending it.
   Esc should cancel and preserve the draft.

The in-memory arrow history holds up to 100 distinct inputs. Nonempty prefixes match single-line
entries only. With no match, Pi keeps its normal autocomplete and cursor behavior.

The [pi-history-search picker](https://pi-plugins.vercel.app/plugins/pi-history-search/) reads
user messages from the active branch only. It does not scan other sessions, seed the arrow
history, or create a separate disk index. A slash command can be in live arrow history without
being a saved user message. Leave the dedicated history keybindings unassigned to keep this
extension's plain Up/Down behavior.

## Saved prompts

`Ctrl+S` in the composer saves the draft to a list kept per working directory, in Pi's session
directory (`saved-prompts.json`), outside the session tree: `/tree`, new sessions and resumes keep
it. A prompt saved again moves to the newest place. `/saved-prompts` lists them, newest first, and
puts the chosen one into the composer. `config.json` sets the key (`savePromptKey`) and how many
are kept (`savedPromptLimit`, default 20, at most 10000). Inside a tmux whose prefix is `C-s` (the
remote config's), `Ctrl+S` never reaches Pi: pick another key there.

Offline navigation checks: `node --test --test-reporter=spec agentfiles/pi/tests/prefix-history.test.ts`.
