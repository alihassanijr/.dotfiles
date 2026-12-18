# Session manager

Commands that copy the current session. The original session is left untouched. `/branch`
switches to its copy; `/copy-session` keeps you in the current session.

- `/branch NAME` copies the history from the start of the session to the current entry into a
  new session named `NAME`, in the same working directory. Other branches of the original's
  `/tree` are not copied. The copy is made with Pi's own `SessionManager.createBranchedSession`,
  so labels and compaction entries come out as `/clone` writes them.
- `/copy-session PATH` copies the whole session, every branch and its name included, into the
  working directory `PATH`. You stay in the current session; to use the copy, start Pi in
  `PATH` and `/resume` it. `PATH` may be absolute, relative to the current
  working directory, start with `~`, be quoted, or go through a symlink. It is resolved to its
  real path, as Pi does for the directory it starts in, so the copy lands with that directory's
  other sessions. Tab completes directories. The copy is made with Pi's own `SessionManager.forkFrom`, the copy
  `/resume` offers when a session's directory no longer exists.

Unlike Pi's `/clone`, `/fork` and `pi --fork`, a copy records no parent session, so `/resume`
lists it on its own instead of nested under the original.

Both commands refuse while a run is in progress, and in a session that has not been saved yet.
Permissions granted for the session at a prompt do not carry over to the copy.
