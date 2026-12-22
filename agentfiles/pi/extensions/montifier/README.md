<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Montifier

Montifier is Pi's interactive look, not a separate executable or session store: the header,
the composer frame, the boxes around messages and tool calls, the review panel for file
changes, and Vim mode. `pi`, `~/.pi`, keybindings and permissions are unchanged. Run
`make install` when adding its extension link, then restart Pi. Its colors come from the theme
([`themes/README.md`](../../themes/README.md)); `/reload` applies changes, including the
terminal canvas.

## Header, canvas and composer

The header uses plain ASCII for the dome and portico; narrow panes get a compact wordmark. The
header plate sits on the terminal's own background, so it follows the canvas.

Under the logo is a quick report (`report.ts`), refreshed at most every 3 seconds: `[Context]`
(the instruction files in the system prompt), `[Memory]` (one line per GLOBAL layer, project and
PATH, colored `ext.three-level-memory.{global,project,path}`, as `/refresh-memory` prints them),
`[Skills]` (loaded ones in the success color on their own line: auto-loaded, run with `/skill:`,
or successfully read by the model on this branch; then the rest) and `[Extensions]`.
`settings.json` sets
`quietStartup: "header"`, so Pi's own list does not repeat it. `/info` shows the logo and the
report as a notification.

With the `monty` theme, Montifier sets the running terminal's canvas to deep navy (`#071425`)
with OSC 11. The workspace panel uses dark Old Glory Red (`#1B040A`) with white rules, headings
and stars. tmux 3.7-ap1 applies the canvas to the emitting pane. On normal shutdown Pi resets
the background to the terminal default with OSC 111. No Alacritty CLI is needed. If a forced kill
prevents cleanup, `printf '\033]111\007'` in that pane resets it. Both Alacritty configs use
[JetBrainsMono Nerd Font Mono](../../../../README.md#resources); their normal background and
opacity are unchanged.

The editable draft has a bold frame with square corners (`┏━┓`). Its top border shows Pi's
status message, including cancellation hints and the retry countdown, without a spinner. The
frame is white when idle and pulses in a different color for each activity: light Old Glory Red
for work, blue for compaction, lavender for branch summaries and orange for retries.

Each pulse lasts 3.2 seconds at five frames per second. It runs only while the pane and composer
have focus. Typing pauses it until 750 ms after the last key. A pending permission turns the
frame solid amber, even before the dialog opens.

In regular mode, a sent message instead gets a slim left rail: no corner glyphs on the text rows,
no right wall, and no decorative top or bottom row. Blank lines in the message stay intact.

## Messages

In fullscreen mode every message sits on the canvas, framed like a tool call:

- the user's in a rounded box, `ext.montifier.user.border`;
- each thinking run in a rounded box titled Thinking, `ext.montifier.thinking.border`;
- each answer between a rule above and a rule below, `ext.montifier.assistant.border`, with no
  side borders, so lines copied from it carry no border characters.

Pi's own message backgrounds are dropped; code blocks keep the code background. Thinking text
drops its italics: under tmux, italics can show as a highlight behind the text. Regular mode
keeps the slim rail for the user's messages. A box with nothing inside shows its title inside
instead.

## Tool calls

Every tool call in the transcript sits in one kind of box, on the canvas like the messages:
rounded corners, side borders, the tool's header (`edit path`, `$ command`) set into the top
border, and a blank row between calls. The border is `ext.montifier.tool.border`. A failed call
gets `ext.montifier.tool.failedBorder` and its output on a faint red
(`ext.montifier.code.rejectedBg`); the reason after its last blank row stays on the canvas. File
previews sit on the code background (`ext.montifier.code.bg`); a painted row lends its
background to the border cells beside it, so no canvas shows between border and code.

In fullscreen, only the mouse wheel is active. Clicks and drags do nothing, including on
links, menus and permission dialogs. Use Vim mode to select and copy text. This is independent
of whether the [workspace panel](../montifier-panel/README.md) is enabled. If Pi's separate
wheel and mouse handlers aren't available, Montifier warns and leaves native input alone.

Pi previews a write as the new file content, highlighted by file type. Pi 1.10 draws an edit's
diff without syntax colors; Montifier redraws the same diff lines, in the panel and the
transcript, with Pi's own `highlightCode` for the file's language, and marks added and removed
lines with a faint line background (`ext.montifier.diff.addedBg`,
`ext.montifier.diff.removedBg`). Pi's inverted word-level changes are not kept.

## Review panel

The review panel (`../../shared/review-panel/`) shows a pending edit or write in the same box,
pinned above the permission question: `[edit]`, `[new file]` or `[overwrite]` and the path
(relative inside the working directory, absolute elsewhere) in the top border, the lines shown
in the bottom one. Whether a write creates its file is checked when the prompt opens. The frame
is faint when every line is shown, bright and bold while part of the preview is out of view:
orange for changes, green for new files. The panel uses at most half the pane height and always
shows the whole preview: it expands the row Pi would shorten (long writes) and hands it back at
Pi's `Ctrl+O` setting.

While the panel is open, every edit or write call still waiting or running shrinks in the
transcript to its title, marked `minimized`, the one under review included.

Keys: `j`/`k` scroll a line, `Ctrl+F`/`Ctrl+B` a page, `gg`/`G` to either end; the dialog's
choices keep the arrow keys. While the engine's `(r)` reason box is open, the panel leaves every
key to it.

`zM` minimizes the panel to one boxed line, `outstanding change hidden · zR show`; `zR` brings
it back. While minimized:

- the shrunk calls show in full in the transcript;
- the engine's dialog is hidden and gets no keys, so nothing is approved or refused out of
  sight; only Ctrl combinations pass;
- `j`/`k` and `gg`/`G` scroll the transcript, and `Ctrl+F`/`Ctrl+B` page it.

`Ctrl+F`/`Ctrl+B` page the transcript from the composer in either mode. Pi handles these keys
in fullscreen. In regular mode Montifier reads the same bindings from `keybindings.json` and
leaves autocomplete and dialogs in control of their own keys. Search with Vim mode's `/`.

## Vim mode

`Ctrl+P` (`vimModeKey` in `config.json`) replaces the composer with a `VIM MODE` pill and
switches the canvas to `ext.montifier.vim.canvas`. A cursor (an inverted cell) moves through the
conversation; `q`, `Esc` or the same key return to the prompt. Both renderers use the same Vim
commands. Only a theme that defines `ext.montifier.vim.canvas` changes the canvas.

| Keys | Action |
|------|--------|
| `h j k l`, arrows | Move; `j`/`k` keep the column across short lines |
| `Ctrl+D` / `Ctrl+U`, `Ctrl+F` / `Ctrl+B` | Half and full pages; window and cursor move together |
| `gg` / `G`, `H M L` | Ends of the conversation, top, middle and bottom of the view |
| `w b e`, `W B E`, `0 ^ $` | Words, WORDs, line start and end |
| `J` / `K` | Next message (or tool call); `K` goes to the start of the current one first |
| `zM` / `zR` | Fold or open just the thinking or tool box at the cursor; land on its header |
| `/` `?`, `n` `N` | Search forward or back with a Vim pattern, repeat |
| Space | Hide the search highlights; `n` and `N` continue and show them again |
| Up / Down (search line) | Earlier patterns starting with what is typed; `vimSearchHistory` in `config.json` (default 100, at most 10000), kept while Pi runs |
| `*` `#`, `g*` `g#` | Search the word under the cursor, whole or partial |
| `v`, `V`, `Ctrl+V`, `o`, `y`; `yy`, `Y` | Select by character, line or block, swap ends, copy; copy lines |
| `i` | Edit the user message or answer under the cursor (elsewhere: back to the prompt) |
| `u`, `Ctrl+R` | Undo and redo message edits |

The workspace panel hides while Vim mode is active. In normal mode, folding a thinking run
leaves the answer and other runs alone. The same keys in a file review still control only the
review preview.

Counts work as in Vim (`5j`, `3J`, `2n`, `10G`). The cursor stays 5 rows from the edges, as
`scrolloff=5` in the vimrc. In fullscreen, the wheel scrolls and the cursor follows on the next
key. In regular mode the terminal owns the mouse; use the keyboard to move the Vim view.

**Search** uses Vim's pattern syntax (`\v`, `\<`, `\{n,m}`, `\zs`, ...) through
`vim/regexp/`, a vendored copy of [deno-vim-regexp](https://github.com/Milly/deno-vim-regexp)
(MIT). Case follows `ignorecase` and `smartcase`; `*` and `#` ignore `smartcase`, as in Vim.
While typing, the cursor previews the first match and every match in view is highlighted
(`ext.montifier.vim.match`, the current one `ext.montifier.vim.currentMatch`). Esc returns to
where the search started; Enter with nothing typed repeats the last pattern. Matches are per
row: a match split by a wrapped line is not found.

**Copy** uses Pi's `copyToClipboard`; frames are left out and shared indentation is removed.
Over SSH or inside tmux it relies on the terminal accepting OSC 52.

**Editing** (`i`): the composer slot becomes an editor with the message's text. Enter adds a
line, Esc saves, Ctrl+C cancels. A save appends Pi's own `context_edit` entry to the session:
every later request sends the new text, while the session file keeps the original. The
transcript shows the edit, also after a restart or a branch switch. Only text changes; images,
thinking and tool calls stay. Editing waits until a response finishes. `u` and `Ctrl+R` undo
and redo edits, up to 100, kept in `<session file>.vim-edits.json`.

`vim/compat.ts` uses Pi internals for the fullscreen scroll view, the regular renderer's last
frame and visible row range, per-run thinking visibility, message IDs and text, and the session
manager's `appendContextEdit`. `mouse.ts` intercepts the
fullscreen renderer's non-wheel mouse handler because Pi routes it before extension listeners.
Check both when upgrading Pi.

A permission prompt that arrives in Vim mode waits: `montifier-permission-focus` holds it, and the footer
says `leave Vim mode to review`. Leaving Vim mode counts as a keystroke: with an empty editor the
prompt opens at once, with a draft after the usual five seconds. `Ctrl+P` while a prompt is
already showing does nothing.

## Regular mode

`pi --tui-mode regular --resume` selects regular mode for one run. Pi writes the transcript
into terminal scrollback. Paging temporarily displays a slice of the rendered transcript above
the composer. `Ctrl+P` starts Vim on that page. Typing in the composer, paging back to the end
or leaving Vim returns to live output. Inline images aren't retransmitted in the temporary view.

Cursor movement and search highlights stay in the temporary view. Editing or folding an old
message changes the underlying transcript, so Pi can clear and replay scrollback, as it does on
resize. `pi --tui-mode fullscreen --resume` uses Pi's own scroll view instead.
