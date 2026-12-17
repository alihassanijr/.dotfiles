# Paranoia Blues

Paul Simon got his knocking around New York City. This one comes from handing a language model
a shell. Same question either way, before anything happens: whose side is it on?

A [pi](https://pi.dev) extension, three small parts:

- `modes.ts`: permission modes on top of the `@gotgenes/pi-permission-system` engine:
  `manual`, `auto-edit`, `auto-run`. `pi --perm <mode>`, `/perm <mode>`, Shift+Tab to cycle.
  `auto-edit` never passes an edit under a dot-directory of home (a dotfiles repo, Pi's own
  files), even inside the project.
- `veto.ts`: blocks what the engine's wildcards cannot describe (secret-looking variables,
  reverse shells, downloads piped into a shell). Blocks everything when the engine is missing.
- `grants.ts`: `/allow-dir-r PATH`, `/allow-dir-rw PATH`, `/allow-scratch-r`,
  `/allow-scratch-rw` (this working directory's scratch folder). The engine grants nothing an
  extension asks for, and a command cannot run a tool, so the command asks the agent to call
  `allow_dir`. That tool probes the directory with ordinary calls (`ls`, and for `rw` an `edit`
  and a `write` of the directory itself, which fail once approved and write nothing). The engine
  prompts as usual and suggests the directory; choose `s` or `b` to keep it for the session. The
  tool reports what is allowed afterwards.

The engine's rules are in `../../permissions/config.json`. Not a sandbox.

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
