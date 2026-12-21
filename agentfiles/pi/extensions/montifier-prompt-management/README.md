# Prompt management

## Recall by prefix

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
it. Saving a prompt again moves it to the newest position. At the limit, saving a new prompt
automatically evicts the oldest. Restoring a prompt does not change the order.

`Ctrl+Shift+S` or `/saved-prompts` opens the picker, newest first. In the terminal:

* Move with Up/Down or `j`/`k`. Enter restores the highlighted prompt without sending it.
* Delete or Backspace asks for confirmation. Declining keeps the current selection. After deletion,
  the nearest remaining prompt stays selected. Removing the last prompt closes the picker.
* Esc closes the picker without replacing the draft.

`config.json` sets the save and picker shortcuts (`savePromptKey` and `openSavedPromptsKey`) and
how many prompts are kept (`savedPromptLimit`, default 20, at most 10000). If the terminal sends
`Ctrl+Shift+S` as `Ctrl+S`, use `/saved-prompts` or change the picker shortcut.

With the [remote tmux config](../../../../rcfiles/tmux/tmux.conf), press `Ctrl+S` twice to save.
The first press activates the tmux prefix. The second runs `send-prefix`, forwarding `Ctrl+S` to Pi.

Offline navigation checks from the dotfiles repo:

```sh
node --test --test-reporter=spec agentfiles/pi/tests/montifier-prompt-management.test.ts
```
