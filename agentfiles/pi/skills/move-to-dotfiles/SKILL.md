---
name: move-to-dotfiles
description: Move a local Pi project memory or a local Pi skill into a dotfiles repo the user names, so that repo tracks it and its installer links it back. Use when asked to move, promote, track or check in a project memory or skill into a dotfiles repo.
---

# Move a project memory or skill into a dotfiles repo

Copy one local item into a dotfiles repo and add the installer line that links it back. Never
run the installer, git, or anything that deletes; the user does those.

## 1. Pin down what and where

- **Item**, one of:
  - project memory: `~/.pi/agent/memory-projects/<name>/`
  - skill: `~/.pi/agent/skills/<name>/`
- It must be a real directory. A link means it already lives in some repo: report where it
  points and stop.
- **Repo**: the user names it. A plain name `<repo>` means `~/.<repo>`, so "dotfiles" means
  `~/.dotfiles`. An absolute path is used as given. If that directory doesn't exist, stop and
  ask; don't search for alternatives.
- Unclear item, kind or repo: ask before reading anything.

## 2. Find the repo's place for it

- Read only that repo. Find where it already keeps Pi skills or project memories, e.g.
  `agentfiles/pi/skills/<other>/` or `agentfiles/pi/memory-projects/<other>/`, and the
  installer line that links them into `~/.pi/agent/`.
- Follow that layout and that installer's own helpers. One directory per item; never link a
  parent directory. A project memory keeps its name: the target directory is
  `memory-projects/<name>/`.
- The repo has no such place, or no installer that links it: stop and ask where it goes.
- The target already exists: stop. Never overwrite or merge.

## 3. Check the content before it moves

- Ask whether the repo is shared publicly, unless the user already said.
- If shared: list every email address, hostname, internal URL, account or token-like string,
  and every mention of other private repos, projects or internal systems. The user decides
  what to change. Never copy credentials.

## 4. Copy, then verify

- Show the exact copy command and wait for a yes, e.g. `cp -a <source> <target>`. One command
  per call.
- Verify with `diff -r <source> <target>`. Any difference: report it and stop.
- A skill's `SKILL.md` frontmatter `name` must match its directory name.

## 5. Add the installer line

- Add one line for the new item next to the repo's existing ones, in the same style.
- If the repo lists its linked skills or projects in a README table, add a row there too.

## 6. Hand over the switch

The local original stays until the user replaces it. Never link anything by hand; the repo's
installer creates the link, which also proves the new installer line works. Give the user
these steps; run none of them:

1. Back up the local original, e.g. into this session's scratch folder:
   `mv <source> <scratch>/<name>.local-backup`
2. Rerun the repo's installer (e.g. its `make`) and answer its prompts.
3. Check:
   - skill: `/reload`, then the skill is listed;
   - project memory: `/refresh-memory`, then `/memory` shows the project's index status.
4. Delete the backup only once everything works, and only with a separate yes.

## Report

- Item, source, target, the installer line added, and the files copied.
- What the user still has to run.
- Anything flagged in step 3.
