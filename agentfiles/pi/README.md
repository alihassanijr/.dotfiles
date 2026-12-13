<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Pi setup

Config for the [Pi](https://pi.dev) coding agent, linked into `~/.pi/agent` by
`link_agentfiles` (`installer/configs.sh`). The binary is pinned in
`installer/dependencies/pi.sh`.

Nothing here has been run or type-checked yet. Do the first-run checks below before trusting it.

## What lands where

| Here | In `~/.pi/agent` |
|------|------------------|
| `settings.json` | `settings.json` |
| `models.json` | `models.json` (Astra context windows only; keep credentials out of this file) |
| `keybindings.json` | `keybindings.json` |
| `AGENTS.md` | `AGENTS.md` (global instructions) |
| `permissions/config.json` | `extensions/pi-permission-system/config.json` (rulebook) |
| `extensions/paranoia-blues/` | `extensions/paranoia-blues/` (permission modes, veto) |
| [`extensions/permission-focus/`](extensions/permission-focus/README.md) | `extensions/permission-focus/` (defer dialogs while typing) |
| `extensions/memory/` | `extensions/memory/` |
| `extensions/footer/` | `extensions/footer/` (one-line Powerline-style status bar) |
| `extensions/montifier/` | `extensions/montifier/` (Monticello header, compact prompt panels and composer frame) |
| [`extensions/prefix-history/`](extensions/prefix-history/README.md) | `extensions/prefix-history/` (Up/Down recall by typed prefix) |
| `themes/monty.json` | `themes/monty.json` (OG Blue / OG Red on the Vim GitHub Dark palette) |
| `../claude/skills/{tmnt,caveman}` | `skills/{tmnt,caveman}` |
| `../claude/MEMORY.md`, `../claude/memory/` | `memory/public/MEMORY.md`, `memory/public/memory/` |

Machine-local, never tracked: `auth.json`, `mcp-auth.json`, `trust.json`, `sessions/`.

## Permissions

- Engine: `@gotgenes/pi-permission-system`, pinned in `settings.json`. Pi installs the pinned
  packages on first start through `npm`, which comes with node
  (`installer/dependencies/node.sh`). To update: change the version, read its upgrade notes.
- Rules: `permissions/config.json`. Allow / ask / deny per tool, path and shell command.
- Modes and extra blocks: `extensions/paranoia-blues/` (its README).
- While typing, `permission-focus` holds remaining asks until five seconds after the last input.
  Type `\r` at the end of the draft for immediate review. Neither path grants permission.
- No engine, no tools: if the engine is not loaded, paranoia-blues blocks every tool call.

## Montifier appearance

Montifier is the interactive identity, not a separate executable or session store. Run `make install`
when adding its extension link, then restart Pi. `pi`, `~/.pi`, keybindings and permissions are unchanged.
The header uses plain ASCII for the dome and portico; narrow panes get a compact wordmark.
The editable draft has a closed rounded frame and retains the native working indicator. In
regular mode, a sent message instead gets a slim left rail: no corner glyphs on the text rows,
no right wall, and no decorative top or bottom row. Blank lines in the message stay intact.

Both Alacritty configs use [JetBrainsMono Nerd Font Mono](../../README.md#resources). Their
normal background and opacity are unchanged. With the `monty` theme, Montifier sets the running
terminal's canvas to navy (`#08182C`) with OSC 11; tmux 3.7-ap1 applies this to the emitting pane.
On normal shutdown it resets the background to the terminal default with OSC 111. No Alacritty
CLI is needed. If a forced kill prevents cleanup, `printf '\033]111\007'` in that pane resets it.

Regular mode writes resumed history into terminal scrollback. For a long session, try
`pi --tui-mode fullscreen --resume`: Pi's own scroll view follows the end instead of printing
all those rows into terminal scrollback. This is a one-run choice; the compact sent-message
layout above is regular-mode only.

## Prompt history

`prefix-history` handles Up/Down (all recent inputs from a blank editor; prefix matches otherwise).
Ctrl+R (or `/history-search`) lists matching user prompts from the active session branch.
Up/Down scrolls through matches; Enter restores one for editing without sending it. Only the
`pi-history-search` extension is enabled from the Git suite pinned in `settings.json`. See the
[prefix-history checks](extensions/prefix-history/README.md).

## MCP

Pi's built-in MCP client uses `tool_search` for discovery. `settings.json` disables the built-in
`codemode` extension. Keep server definitions and credentials out of this repo.

In `~/.pi/agent/mcp.json`, set `"exposure": "deferred"` on each server and use `toolExposure`
for frequent tools, e.g. `"toolExposure": { "lookup": "direct" }`. Use the server's original
tool names, not Pi's `mcp__` prefix. Pi defaults new servers to `codemode` if exposure is omitted;
use `--exposure deferred` with `pi mcp add`. Check the effective exposure in `/mcp`.
Every call still passes the permission rulebook.

## Memory

`extensions/memory/`: three scopes in the system prompt.

| Scope | Applies to | Lives in |
|-------|------------|----------|
| GLOBAL | every session | `~/.pi/agent/memory/<layer>/MEMORY.md` + `memory/` |
| PROJECT | a named project across local clones | `~/.pi/agent/memory-projects/<name>/` |
| PATH | one working directory | `~/.pi/agent/memory-paths/<mangled cwd>/` |

`/project dotfiles tooling` replaces the active list with those two projects. On conflicts,
`tooling` wins over `dotfiles`; PATH still wins over both, and both win over GLOBAL. At startup,
pass the list as one argument: `pi --project "dotfiles tooling"`. `/project` shows the selection,
`/project none` clears it, and `/memory` reports each project's directory and index status at
last refresh. Selection alone does not mean the index loaded.

In the TUI, `/project <names>` and an explicit `--project` at startup offer to create missing
`memory/` directories and `MEMORY.md` indexes. Declining still selects the projects. Existing
indexes are never overwritten. Restoring a saved selection and compacting do not create files.

`save_memory` takes an explicit scope and a kebab-case slug, not a file path. PROJECT accepts
an active project name (optional when only one is selected); GLOBAL requires a layer name.
Read precedence never chooses a write target. A failed PROJECT save never falls back to PATH.
For PROJECT and GLOBAL, the tool asks for confirmation of the specific change. This is separate
from Pi's permission prompts: the tool calls `read`, `write` and `edit` through Pi, in sequence.

Read the existing note before updating it with `replace: true`. The tool preserves its section;
new entries default to `# Context-dependent` unless `alwaysRead: true`. It reports success with
both paths only after checking the note and its index entry. The two writes are not atomic: if
the index step fails, the note can remain on disk. After addressing the error, repeating the same
save can repair the index without rewriting the note.

Only GLOBAL is tracked by default. Its layers live under `~/.pi/agent/memory/`; this repo links
`public`. PROJECT and PATH are machine-local. To track one, put its directory in a repo and
symlink it yourself. The installer does not link either scope or migrate old project notes.
The extension no longer reads `<layer>/projects/<name>/`.

## Web search and fetch

`@kvidzibo/pi-web-access`, pinned in `settings.json`. Tools: `web_search` (Exa, DuckDuckGo as
fallback; no API key), `fetch_content` (this machine fetches the URL), `get_search_content`
(reads its cache, `~/.pi/agent/web-access-cache`). Queries and fetches go out to the public
internet. Every call passes the permission rulebook.

## First-run checks

1. Start `pi` in a scratch directory with no project selected. The prompt frame is inset two
   columns. The footer shows a `MANUAL` block without a shortcut hint or memory badge. Shift+Tab cycles
   `MANUAL` (green), `AUTO-EDIT` (purple), and `AUTO-RUN` (red) with the `monty` theme.
   The footer arrows point toward the center. Selected projects appear as `▤ mem:` on the left;
   the directory and Git branch have separate adjacent blocks on the right. Long paths shorten
   from the left, then disappear if too little room remains. The context meter turns amber at
   70% and red at 90%; it drops before its percentage and window limit. Permission status takes
   priority if neither fits.
   `/thinking <level>` sets the thinking level.
2. `/memory` lists the global layer `public`. Run `/project dotfiles tooling`, then `/memory`:
   the project paths should end in `memory-projects/dotfiles` and `memory-projects/tooling`,
   in that order. Run `/project none` to clear both; the path scope should not change.
3. Ask it to write a file: the engine's approval dialog appears. Deny: the write is blocked.
4. `/perm auto-edit`, ask again: the write runs unasked; a `make` still asks.
5. `/perm auto-run`: `mkdir x` runs unasked; `git status` still asks; `rm -rf x` is refused.
6. A startup error about the permission engine, or every tool call blocked, means the package
   did not install. Fix that before using Pi for real work.
