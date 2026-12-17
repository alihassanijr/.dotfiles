<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Pi setup

Config for the [Pi](https://pi.dev) coding agent, installed into `~/.pi/agent` by
`link_agentfiles` (`installer/configs.sh`). The binary is pinned in
`installer/dependencies/pi.sh`.

Nothing here has been run or type-checked yet. Do the first-run checks below before trusting it.

## What lands where

| Here | In `~/.pi/agent` |
|------|------------------|
| `settings.json` | `settings.json` |
| `models.json` | `models.json` (reference: Astra context window overrides) |
| `mcp.json` | `mcp.json` (reference: empty server map) |
| `keybindings.json` | `keybindings.json` |
| `AGENTS.md` | `AGENTS.md` (global instructions) |
| `permissions/config.json` | `extensions/pi-permission-system/config.json` (rulebook) |
| `extensions/paranoia-blues/` | `extensions/paranoia-blues/` (permission modes, veto) |
| [`extensions/permission-focus/`](extensions/permission-focus/README.md) | `extensions/permission-focus/` (defer dialogs while typing) |
| `extensions/memory/` | `extensions/memory/` |
| `extensions/scratch/` | `extensions/scratch/` (private temporary files per session) |
| `extensions/model-discovery/` | `extensions/model-discovery/` (opt-in model catalogs) |
| `extensions/footer/` | `extensions/footer/` (one-line Powerline-style status bar) |
| `extensions/montifier/` | `extensions/montifier/` (Monticello header, compact prompt panels and composer frame) |
| [`extensions/prefix-history/`](extensions/prefix-history/README.md) | `extensions/prefix-history/` (Up/Down recall by typed prefix) |
| `themes/monty.json` | `themes/monty.json` (OG Blue / OG Red on the Vim GitHub Dark palette) |
| `skills/tmnt/` | `skills/tmnt/` |
| `memory/` | `memory/dotfiles/` |

`models.json` and `mcp.json` are reference files, not symlinks. The `update_json` helper uses
`jq` to update the local files recursively. Reference values win on matching keys; arrays
are replaced, not appended. Other keys stay, even if removed from a reference. A legacy
symlink becomes a local file without changing its target. Rerun the installer after editing
a reference. Open `/model` to refresh models or use `/reload` for MCP changes.

Pi owns its public memory and skills. Link each skill explicitly, never the entire `skills/`
directory, so independently installed skills can coexist.

Machine-local, never tracked: `auth.json`, `mcp-auth.json`, `trust.json`, `sessions/`.

## Model discovery

Set `"discoverModels": true` on a provider in `~/.pi/agent/models.json` alongside `baseUrl`
(including the API version) and `api`. Run `/reload` after changing the opt-in, then `/model`.
Only opted-in providers are queried. The extension requests `GET <baseUrl>/models` with the API
key Pi resolves for that provider. Use HTTPS or loopback HTTP. Redirects are rejected.

Pi restores the last successful catalog from `models-store.json` before refreshing online.
A failed or empty response leaves that catalog in place. Each unique ID is offered as a chat
model, not tested for chat or tool support. Missing token limits use Pi's `models.json` defaults;
use `modelOverrides` for capabilities the endpoint doesn't report.

Set `"defaultReasoning": true` on a provider to enable thinking controls when its catalog
omits a boolean `reasoning` flag. Explicit `true` or `false` from the endpoint takes precedence.
Use `modelOverrides` with `"reasoning": false` or `true` for individual model IDs. After changing
`defaultReasoning`, open `/model` online to refresh the cached capabilities.

## Permissions

- Engine: `@gotgenes/pi-permission-system`, pinned in `settings.json`. Pi installs the pinned
  packages on first start through `npm`, which comes with node
  (`installer/dependencies/node.sh`). To update: change the version, read its upgrade notes.
- Rules: `permissions/config.json`. Allow / ask / deny per tool, path and shell command.
- Modes and extra blocks: `extensions/paranoia-blues/` (its README).
- While typing, `permission-focus` holds remaining asks until five seconds after the last input.
  Type `\r` at the end of the draft for immediate review. Neither path grants permission.
- No engine, no tools: if the engine is not loaded, paranoia-blues blocks every tool call.

## Workspace scratch

Pi groups scratch by working directory: `~/.pi/agent/scratch/--<workdir>--/<session-hash>/`.
The 12 hex digits come from the physical path and Pi session ID. Reloading or resuming the same
session reuses its folder. New sessions, clones and forks get separate folders.
The scratch extension moves completed Bash and native MCP text outputs that Pi saved to temporary
files there, and updates the paths in the results. It does not change `TMPDIR` or expire files.

On the first external-directory prompt for this session's scratch folder, choose `b` to allow
both reads and writes for the session. Check that the prompt names the session hash, not the
workdir parent. Paranoia Blues handles the separate blanket `edit`/`write` question for scratch files,
even in manual mode. Explicit restrictions and shell permissions are unchanged.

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

Extension-specific colors live under `vars` in `themes/monty.json`, not Pi's closed `colors`
map. For example, `extensionColor(theme, "review.accent", "warning")` from `shared/theme.ts`
reads `ext.review.accent` (a color or variable reference) and falls back to Pi's `warning`.
Use `/reload` to apply changes, including the terminal canvas.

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

`/project-add <names>` appends projects and `/project-drop <names>` removes them, for this
session only. `/project-pin <names>` pins projects to the working directory and loads them now;
new sessions there start with the pins (`pinned-projects.json` in Pi's session directory, keyed
by working directory; unsaved sessions can't pin). Pinned names are bold in the footer's `▤ mem:` block. `/project-pin` alone lists the
pins; `/project-unpin <names>` removes them, and running sessions keep their list. `--project`
and a resumed session's own selection win over pins. The project commands tab-complete names
from `~/.pi/agent/memory-projects/`.

Memory is written with the ordinary `write` and `edit` tools, so every note and index change
goes through the permission engine like any other file: its rules, its prompt with Montifier's
review panel, and its session grants. Memory files sit outside the project, so they ask even in
auto-edit. The memory instructions still tell the agent to stop and ask in chat before changing
GLOBAL memory or any ALWAYS READ entry; that part is an instruction, not enforcement.

After a successful `write` or `edit` under a loaded memory directory, the extension reloads all
loaded memory. `/refresh-memory` does the same on demand, for edits made elsewhere (another
session, an editor, `sed`). Either way the model sees one current copy: the extension rewrites
the leading system message on each request and drops the patches Pi would otherwise append, at
the cost of one prompt-cache miss per change.

`extensions/memory/config.json` lists skills whose full `SKILL.md` text joins the prompt every
session as a `<name>_skill` section (TMNT by default). Each entry names the standalone messages
that turn the skill off or back on for the session branch; `/<name>` and `/skill:<name>` also
turn it on.

`shared/review-panel/` also frames Montifier's pending file edits and writes, pinned above the
permission question. `Ctrl+F`/`Ctrl+B` scroll its body; `zM` minimizes it to its title and
path, `zR` restores it. While minimized, the pending row shows its full diff in the transcript
and `Ctrl+F`/`Ctrl+B` scroll the transcript instead (`keybindings.json` binds them to Pi's
transcript paging everywhere, replacing their editor cursor moves). Approval keys still go to
the engine. While the engine's `(r)` reason box is open, the panel leaves every key to it.
The panel uses at most half the pane height. Its frame is a faint orange when every row is
shown, and bright, bold orange while part of the preview is out of view; its bottom line counts
the lines shown. Completed file rows
retain Pi's native history.

GLOBAL layers are peers. The extension reads each direct child's `MEMORY.md` under
`~/.pi/agent/memory/`, in name order. This repo links its entire `memory/` as the `dotfiles`
layer. It is loaded every session, independently of the `dotfiles` project. The extension
never discovers projects inside layers.

PROJECT directories live separately under `~/.pi/agent/memory-projects/`. This installer leaves
that directory and all named projects untouched. Reconcile name conflicts manually; never move
an unreviewed local history into a public repo.

A PROJECT directory can be local or one direct link to a `memory-projects/<same-name>/`
directory elsewhere, for example in a tracked repo. PATH stays local.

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
   the directory and Git branch have separate adjacent blocks on the right. A session named
   with `/name` appears in the middle, and is the first thing dropped when space runs out. Long paths shorten
   from the left, then disappear if too little room remains. The context meter turns amber at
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
