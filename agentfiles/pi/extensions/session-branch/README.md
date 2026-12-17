# Session branch

`/branch NAME` copies the current session's history, root to the current entry, into a new
session named `NAME` and switches to it. The original session is left untouched.

Unlike Pi's `/clone` and `pi --fork`, the copy records no parent session, so `/resume` lists it
on its own instead of nested under the original. Other branches of the original's `/tree` are
not copied. The copy is made with Pi's own `SessionManager.createBranchedSession`, so labels and
compaction entries come out as `/clone` writes them.

The command refuses while a run is in progress, and in a session that has not been saved yet.
