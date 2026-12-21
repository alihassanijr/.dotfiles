<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Pi setup

Config for the [Pi](https://pi.dev) coding agent. `ensure_pi` in `installer/deps.sh` checks
for Pi and runs `configure_pi` through the shared `configure_dependency` helper.
`installer/dependencies/pi.sh` pins the binary and links the config into `~/.pi/agent`.

Nothing here has been run or type-checked yet. Do the first-run checks below before trusting it.

Each extension and the theme describe themselves in their own README, linked below.

## What lands where

| Here | In `~/.pi/agent` |
|------|------------------|
| `settings.json` | `settings.json` |
| `models.json` | `models.json` (reference: Astra context window overrides) |
| `mcp.json` | `mcp.json` (reference: empty server map) |
| `keybindings.json` | `keybindings.json` |
| `AGENTS.md` | `AGENTS.md` (global instructions) |
| `permissions/config.json` | `extensions/pi-permission-system/config.json` (rulebook) |
| [`extensions/paranoia-blues/`](extensions/paranoia-blues/README.md) | `extensions/paranoia-blues/` (permission modes, veto) |
| [`extensions/montifier-permission-focus/`](extensions/montifier-permission-focus/README.md) | `extensions/montifier-permission-focus/` (defer dialogs while typing) |
| [`extensions/three-level-memory/`](extensions/three-level-memory/README.md) | `extensions/three-level-memory/` (GLOBAL, PROJECT and PATH memory, auto-loaded skills) |
| [`extensions/montifier-gpt-therapy/`](extensions/montifier-gpt-therapy/README.md) | `extensions/montifier-gpt-therapy/` (OpenAI prompt and response verbosity) |
| [`extensions/montifier-scratch-space/`](extensions/montifier-scratch-space/README.md) | `extensions/montifier-scratch-space/` (private temporary files per session) |
| [`extensions/montifier-model-discovery/`](extensions/montifier-model-discovery/README.md) | `extensions/montifier-model-discovery/` (opt-in model catalogs) |
| [`extensions/montifier-footer/`](extensions/montifier-footer/README.md) | `extensions/montifier-footer/` (one-line Powerline-style status bar) |
| [`extensions/montifier-panel/`](extensions/montifier-panel/README.md) | `extensions/montifier-panel/` (Ctrl+L workspace panel) |
| [`extensions/montifier/`](extensions/montifier/README.md) | `extensions/montifier/` (header, message and tool boxes, review panel, Vim mode) |
| [`extensions/montifier-prompt-management/`](extensions/montifier-prompt-management/README.md) | `extensions/montifier-prompt-management/` (prefix recall and saved prompts) |
| [`extensions/montifier-session-manager/`](extensions/montifier-session-manager/README.md) | `extensions/montifier-session-manager/` (`/branch NAME`, `/copy-session PATH`: standalone copies of this session) |
| [`themes/monty.json`](themes/README.md) | `themes/monty.json` (OG Blue / OG Red on the Vim GitHub Dark palette) |
| `skills/tmnt/` | `skills/tmnt/` |
| `skills/astra-comical/` | `skills/astra-comical/` (auto-loaded for GPT and Astra models) |
| `skills/move-to-dotfiles/` | `skills/move-to-dotfiles/` (move a local project memory or skill into a named dotfiles repo) |
| `memory/` | `memory/dotfiles/` |

`models.json` and `mcp.json` are reference files, not symlinks. The `update_json` helper uses
`jq` to update the local files recursively. Reference values win on matching keys; arrays
are replaced, not appended. Other keys stay, even if removed from a reference. A legacy
symlink becomes a local file without changing its target. Rerun the installer after editing
a reference. Open `/model` to refresh models or use `/reload` for MCP changes.

Pi owns its public memory and skills. Link each skill explicitly, never the entire `skills/`
directory, so independently installed skills can coexist.

Machine-local, never tracked: `auth.json`, `mcp-auth.json`, `trust.json`, `sessions/`.

## Permissions

- Engine: `@gotgenes/pi-permission-system`, pinned in `settings.json`. Pi installs the pinned
  packages on first start through `npm`, which comes with node
  (`installer/dependencies/node.sh`). To update: change the version, read its upgrade notes.
- Rules: `permissions/config.json`. Allow / ask / deny per tool, path and shell command.
- Modes and extra blocks: [`extensions/paranoia-blues/`](extensions/paranoia-blues/README.md).
- While typing, [`montifier-permission-focus`](extensions/montifier-permission-focus/README.md) holds remaining
  asks until five seconds after the last input. Type `\r` at the end of the draft for immediate
  review. Neither path grants permission.
- No engine, no tools: if the engine is not loaded, paranoia-blues blocks every tool call.

## Prompt management

[`montifier-prompt-management`](extensions/montifier-prompt-management/README.md) handles Up/Down
recall by prefix and saved drafts. `Ctrl+S` saves a draft. `Ctrl+Shift+S` or `/saved-prompts` opens
the picker for the current working directory.

`Ctrl+R` or `/history-search` searches the active branch through `pi-history-search`, the only
extension enabled from the Git suite pinned in `settings.json`.

## MCP

Pi's built-in MCP client uses `tool_search` for discovery. `settings.json` disables the built-in
`codemode` extension. Keep server definitions and credentials out of this repo.

In `~/.pi/agent/mcp.json`, set `"exposure": "deferred"` on each server and use `toolExposure`
for frequent tools, e.g. `"toolExposure": { "lookup": "direct" }`. Use the server's original
tool names, not Pi's `mcp__` prefix. Pi defaults new servers to `codemode` if exposure is omitted;
use `--exposure deferred` with `pi mcp add`. Check the effective exposure in `/mcp`.
Every call still passes the permission rulebook.

## Web search and fetch

`@kvidzibo/pi-web-access`, pinned in `settings.json`. Tools: `web_search` (Exa, DuckDuckGo as
fallback; no API key), `fetch_content` (this machine fetches the URL), `get_search_content`
(reads its cache, `~/.pi/agent/web-access-cache`). Queries and fetches go out to the public
internet. Every call passes the permission rulebook.

## First-run checks

1. Start `pi` in a scratch directory with no project selected. The prompt frame is inset two
   columns. The footer shows a `MANUAL` block without a shortcut hint or memory badge. Shift+Tab cycles
   the mode badge through `MANUAL` (blue), `AUTO-EDIT` (gray) and `AUTO-RUN` (burgundy).
   The center band stays dark navy.
   The footer arrows point toward the center. A session named with `/name` appears beside the
   mode. In both regular and fullscreen modes the Montifier panel shows the directory, Git branch
   and selected memory projects. Ctrl+L cycles Brief, Detailed and Hidden. `/montifier-panel` toggles the panel
   and its shortcut without changing the footer. The context meter turns amber at
   70% and red at 90%; it drops before its percentage and window limit. Permission status takes
   priority if neither fits.
   `/thinking <level>` sets the thinking level.
2. `/memory` lists the global layer `dotfiles`. Run `/project dotfiles tooling`, then `/memory`:
   the project paths should end in `memory-projects/dotfiles` and `memory-projects/tooling`,
   in that order. Run `/project none` to clear both; the path scope should not change.
3. Ask it to write a file: the engine's approval dialog appears. Deny: the write is blocked.
4. `/perm auto-edit`, ask again: the write runs unasked; a `make` still asks.
5. `/perm auto-run`: `mkdir x` runs unasked; `git status` still asks; `rm -rf x` is refused.
6. A startup error about the permission engine, or every tool call blocked, means the package
   did not install. Fix that before using Pi for real work.
