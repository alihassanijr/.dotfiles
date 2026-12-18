<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Model discovery

Opt-in model catalogs for providers in `~/.pi/agent/models.json`.

Set `"discoverModels": true` on a provider alongside `baseUrl` (including the API version) and
`api`. Run `/reload` after changing the opt-in, then `/model`. Only opted-in providers are
queried. The extension requests `GET <baseUrl>/models` with the API key Pi resolves for that
provider. Use HTTPS or loopback HTTP. Redirects are rejected.

Pi restores the last successful catalog from `models-store.json` before refreshing online.
A failed or empty response leaves that catalog in place. Each unique ID is offered as a chat
model, not tested for chat or tool support. Missing token limits use Pi's `models.json` defaults;
use `modelOverrides` for capabilities the endpoint doesn't report.

Set `"defaultReasoning": true` on a provider to enable thinking controls when its catalog
omits a boolean `reasoning` flag. Explicit `true` or `false` from the endpoint takes precedence.
Use `modelOverrides` with `"reasoning": false` or `true` for individual model IDs. After changing
`defaultReasoning`, open `/model` online to refresh the cached capabilities.
