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
| `keybindings.json` | `keybindings.json` |
| `AGENTS.md` | `AGENTS.md` (global instructions) |
| `permissions/config.json` | `extensions/pi-permission-system/config.json` (rulebook) |
| `extensions/paranoia-blues/` | `extensions/paranoia-blues/` (permission modes, veto) |
| [`extensions/permission-focus/`](extensions/permission-focus/README.md) | `extensions/permission-focus/` (defer dialogs while typing) |
| `extensions/memory/` | `extensions/memory/` |
| `extensions/footer/` | `extensions/footer/` (one-line footer) |
| [`extensions/prefix-history/`](extensions/prefix-history/README.md) | `extensions/prefix-history/` (Up/Down recall by typed prefix) |
| `themes/tmnt.json` | `themes/tmnt.json` (the theme `settings.json` selects) |
| `../claude/skills/{tmnt,caveman}` | `skills/{tmnt,caveman}` |
| `../claude/MEMORY.md`, `../claude/memory/` | `memory/public/MEMORY.md`, `memory/public/memory/` |

Machine-local, never tracked: `auth.json`, `mcp-auth.json`, `trust.json`, `sessions/`.

## Permissions

- Engine: `@gotgenes/pi-permission-system`, pinned in `settings.json`. Pi installs the pinned
  packages on first start through `npm`, which comes with node
  (`installer/dependencies/node.sh`). To update: change the version, read its upgrade notes.
- Rules: `permissions/config.json`. Allow / ask / deny per tool, path and shell command.
- Modes and extra blocks: `extensions/paranoia-blues/` (its README).
- While typing, `permission-focus` holds remaining asks. Type `\r` at the end of the draft to
  review the pending batch. Every decision still goes through the engine.
- No engine, no tools: if the engine is not loaded, paranoia-blues blocks every tool call.

## Prompt history

`prefix-history` handles Up/Down (all recent inputs from a blank editor; prefix matches otherwise).
Ctrl+R (or `/history-search`) lists matching user prompts from the active session branch.
Up/Down scrolls through matches; Enter restores one for editing without sending it. Only the
`pi-history-search` extension is enabled from the Git suite pinned in `settings.json`. See the
[prefix-history checks](extensions/prefix-history/README.md).

## MCP

`pi-mcp-adapter`, pinned in `settings.json`. Servers go in `~/.pi/agent/mcp.json`; this repo
ships none. Every MCP call passes the permission rulebook.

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
`/project none` clears it, and `/memory` lists the selected project directories in order.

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

1. Start `pi` in a scratch directory. Footer shows `⏸ manual (shift+tab to cycle)` and `mem`.
   Shift+Tab cycles manual, auto-edit, auto-run; `/thinking <level>` sets the thinking level.
2. `/memory` lists the global layer `public`. Run `/project dotfiles tooling`, then `/memory`:
   the project paths should end in `memory-projects/dotfiles` and `memory-projects/tooling`,
   in that order. Run `/project none` to clear both; the path scope should not change.
3. Ask it to write a file: the engine's approval dialog appears. Deny: the write is blocked.
4. `/perm auto-edit`, ask again: the write runs unasked; a `make` still asks.
5. `/perm auto-run`: `mkdir x` runs unasked; `git status` still asks; `rm -rf x` is refused.
6. A startup error about the permission engine, or every tool call blocked, means the package
   did not install. Fix that before using Pi for real work.
