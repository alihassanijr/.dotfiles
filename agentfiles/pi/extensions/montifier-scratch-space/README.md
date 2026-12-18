<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Scratch

A private folder for temporary files per session:
`~/.pi/agent/scratch/--<workdir>--/<session-hash>/`. The 12 hex digits come from the physical
path and the Pi session ID. Reloading or resuming the same session reuses its folder; new
sessions, clones and forks get separate folders. The extension tells the model the folder's path
in the system prompt.

It moves completed Bash and native MCP text outputs that Pi saved to temporary files into the
folder, and updates the paths in the results. It does not change `TMPDIR` or expire files.

Scratch has no special permissions: the folder sits outside the project, so the engine asks like
anywhere else. To allow it for the session, at the first outside-directory prompt press `e`,
shorten the pattern to the session's folder (or to `--<workdir>--/` for every session of that
working directory), then `b` for reads and writes. The `write` and `edit` tools ask once more
each; `e` and `s` there cover the same folder.
