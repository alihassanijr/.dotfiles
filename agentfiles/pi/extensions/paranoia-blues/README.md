# Paranoia Blues

Paul Simon got his knocking around New York City. This one comes from handing a language model
a shell. Same question either way, before anything happens: whose side is it on?

A [pi](https://pi.dev) extension, two small parts:

- `modes.ts`: permission modes on top of the `@gotgenes/pi-permission-system` engine:
  `manual`, `auto-edit`, `auto-run`. `pi --perm <mode>`, `/perm <mode>`, Shift+Tab to cycle.
- `veto.ts`: blocks what the engine's wildcards cannot describe (secret-looking variables,
  reverse shells, downloads piped into a shell). Blocks everything when the engine is missing.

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
