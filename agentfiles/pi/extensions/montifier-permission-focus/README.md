# Permission focus

Controls when Pi's permission dialog opens, not which tools may run. The rulebook puts this
reviewer **after** `paranoia-blues`. A policy deny still denies; a mode that already allowed a
call doesn't need a second review. Non-TUI sessions pass through to the normal engine.

- With an empty editor and no input in the preceding 750 ms, the dialog opens immediately.
- Otherwise the footer shows the pending count and typing stays in the editor. After five seconds
  without typing, review opens automatically, leaving the draft intact. New input restarts the
  clock; new asks do not. A draft already idle for five seconds does not delay a new dialog.
- While Montifier's Vim mode replaces the editor, every ask is held, even one from a batch
  already released, and nothing opens. The footer says `leave Vim mode to review`. Leaving Vim
  mode counts as a keystroke: with an empty editor review opens at once, with a draft five
  seconds later. Montifier announces Vim mode on the `montifier:vim-mode` event.
- To review immediately, type `\r` (backslash followed by lowercase `r`, no Enter) at the **end**
  of the draft, or use `/review-permissions` from an empty editor. Both manual and automatic
  review hand the batch to the engine's own
  serialized dialog queue; each prompt still needs its normal decision. Pi checks tool calls
  one at a time even in parallel execution mode. Releasing A also opens review for B if both
  were announced in the same assistant message. Their nested tool calls are part of that batch.
- The footer counts unanswered permission requests separately from unfinished batch calls.
  Between checks it can say `1 batch call unfinished`: another dialog may still open.
  The status clears silently when the batch ends. Unfinished calls are not predictions of
  future dialogs; a call can take time to run after its final check.
  The next batch checks the editor again. Aborting a run denies its parked asks; teardown denies
  any still parked in that session. The engine owns prompts already shown and its dialog timeout.

## Checking it

After installation and reload, use a scratch session in `manual` mode. Ask Pi to request a
harmless command that normally asks, then start a draft before the request arrives. Wait for
`permissions pending`, type `\r`, and **deny** the request in the engine's own dialog. Check that
the tool didn't run, the draft text is restored, and the count reaches zero. For a batch of two
`printf` calls, release once, deny the first and allow the second. The second dialog should open
without another `\r`, and the status should clear without a notification. Try again without
`\r`: type another character after four seconds and check that the dialog opens five seconds
after that character, with the draft unchanged. Also try an empty idle editor and aborting
while an ask is parked.

Offline queue checks (no Pi process or provider; from the dotfiles repo):

```sh
node --test --test-reporter=spec agentfiles/pi/tests/montifier-permission-focus.test.ts
```
