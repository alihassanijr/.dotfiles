<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Memory

Notes from earlier sessions, put into the system prompt in three scopes.

| Scope | Applies to | Lives in |
|-------|------------|----------|
| GLOBAL | every session | `~/.pi/agent/memory/<layer>/MEMORY.md` + `memory/` |
| PROJECT | a named project across local clones | `~/.pi/agent/memory-projects/<name>/` |
| PATH | one working directory | `~/.pi/agent/memory-paths/<mangled cwd>/` |

## Projects

`/project dotfiles tooling` replaces the active list with those two projects. On conflicts,
`tooling` wins over `dotfiles`; PATH still wins over both, and both win over GLOBAL. At startup,
pass the list as one argument: `pi --project "dotfiles tooling"`. `/project` shows the selection,
`/project none` clears it.

In the TUI, `/project <names>` and an explicit `--project` at startup offer to create missing
`memory/` directories and `MEMORY.md` indexes. Declining still selects the projects. Existing
indexes are never overwritten. Restoring a saved selection and compacting do not create files.

`/project-add <names>` appends projects and `/project-drop <names>` removes them, for this
session only. `/project-pin <names>` pins projects to the working directory and loads them now;
new sessions there start with the pins (`pinned-projects.json` in Pi's session directory, keyed
by working directory; unsaved sessions can't pin). Pinned names are bold in the
[workspace panel](../montifier-panel/README.md). `/project-pin` alone lists the pins;
`/project-unpin <names>` removes them, and
running sessions keep their list. `--project` and a resumed session's own selection win over
pins. The project commands tab-complete names from `~/.pi/agent/memory-projects/`.

## Loading

Each `MEMORY.md` is an index: lines above the first heading are ignored, then `# Heading`
sections of `- [Title](relative/path.md) hook` lines. Notes under a heading that reads exactly
`ALWAYS READ` are inlined in full; the rest are listed with their path and read on demand.

- The index and every note must be a regular file inside the memory root's real path, or inside
  the real folder of a `MEMORY.md` + `memory/` pair linked into the same folder. Anything else
  is listed as `[not loaded: <reason>]` and never read. `MEMORY.md` is capped at 256 KiB.
- ALWAYS READ notes share a 48 KiB budget, spent GLOBAL first, then projects, then PATH. A note
  that is not inlined (over budget, unreadable, missing, or holding a closing memory tag) is
  marked `[not inlined: <reason>; read the file]`.
- An index line holding a closing memory tag is replaced by a marker.

`/memory` and `/refresh-memory` print one status line per GLOBAL layer, project and PATH, e.g.
`13 indexed, 8 inlined`, with `not inlined` and `skipped` counts when there are any. Selection
alone does not mean the index loaded.

GLOBAL layers are peers. The extension reads each direct child's `MEMORY.md` under
`~/.pi/agent/memory/`, in name order. This repo links its entire `memory/` as the `dotfiles`
layer. It is loaded every session, independently of the `dotfiles` project. The extension never
discovers projects inside layers.

PROJECT directories live separately under `~/.pi/agent/memory-projects/`. The installer leaves
that directory and all named projects untouched. Reconcile name conflicts manually; never move
an unreviewed local history into a public repo. A PROJECT directory can be local or one direct
link to a `memory-projects/<same-name>/` directory elsewhere, for example in a tracked repo.
PATH stays local.

## Reading and writing

GLOBAL memory is readable without a prompt. PROJECT and PATH memory sit outside the project and
ask like any other outside file: the rulebook cannot limit them to this session's projects or
working directory.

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

## Auto-loaded skills

`config.json` lists skills whose full `SKILL.md` text joins the prompt as a `<name>_skill`
section. TMNT applies to every model. An optional `modelContains` list restricts a skill to
models whose ID or display name contains any listed substring, ignoring case. Switching models
adds or removes AstraComical without changing the branch's TMNT preference.

Each entry can name standalone messages that turn the skill off or back on for the session
branch; `/<name>` and `/skill:<name>` also turn it on.
