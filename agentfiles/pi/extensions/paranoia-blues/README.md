# Paranoia Blues

Paul Simon got his knocking around New York City. This one comes from handing a language model
a shell. Same question either way, before anything happens: whose side is it on?

A [pi](https://pi.dev) extension, two small parts:

- `modes.ts`: permission modes on top of the `@gotgenes/pi-permission-system` engine:
  `manual`, `auto-edit`, `auto-run`. `pi --perm <mode>`, `/perm <mode>`, Shift+Tab to cycle.
  `auto-edit` never passes an edit under a dot-directory of home (a dotfiles repo, Pi's own
  files), even inside the project, nor one whose path names `.git`, `.pi`, `.envrc` or
  `.vscode` (code that runs later, project policy). Scratch and memory get no special
  treatment: only the engine's prompts grant them.
- `veto.ts`: blocks what the engine's wildcards cannot describe (secret-looking variables,
  reverse shells, downloads piped into a shell). Blocks everything when the engine is missing.

To allow a whole directory for the session, such as this working directory's scratch folder,
press `e` at the engine's prompt, shorten the suggested pattern to the directory, then `s` or
`b` (both directions). Grants come only from the user's answer at a prompt.

The engine's rules are in `../../permissions/config.json`. Not a sandbox.

The footer shows the mode, with `(OFF)` after an automatic mode the engine has not taken the
reviewer for: every ask then goes to you.

Not ready for subagents (see the `TODO(subagents)` notes in `modes.ts`): Pi has none built in,
but before installing an extension that adds them, defer asks forwarded from a subagent and
attach only to this session's engine.

In `auto-run`, a default ask for `web_search`, `fetch_content`, or `get_search_content` from the
pinned web package runs without a prompt. Other modes and explicit policy rules are unchanged.

For native MCP, name individual tools configured with `direct` exposure when launching Pi.
For example, if a configured documentation server exposes `mcp__docs__lookup`:

```sh
pi --perm auto-run --auto-run-mcp-tools mcp__docs__lookup
```

Use comma-separated exact Pi tool names; the default is none. Exposure alone grants no permission.
The flag does not authorize discovery, deferred tools or an entire server. Check `/mcp` before
opting in: the name identifies a tool, not a URL, and trusted projects can override servers.
