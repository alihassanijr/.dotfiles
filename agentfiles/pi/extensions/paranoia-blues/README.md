# Paranoia Blues

Paul Simon got his knocking around New York City. This one comes from handing a language model
a shell. Same question either way, before anything happens: whose side is it on?

A [pi](https://pi.dev) extension, two small parts:

- `modes.ts`: permission modes on top of the `@gotgenes/pi-permission-system` engine:
  `manual`, `auto-edit`, `auto-run`. `pi --perm <mode>`, `/perm <mode>`, Shift+Tab to cycle.
- `veto.ts`: blocks what the engine's wildcards cannot describe (secret-looking variables,
  reverse shells, downloads piped into a shell). Blocks everything when the engine is missing.

The engine's rules are in `../../permissions/config.json`. Not a sandbox.
