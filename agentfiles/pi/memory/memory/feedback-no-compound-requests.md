---
name: feedback-no-compound-requests
description: "One simple bash command per call; several MCP/search/fetch calls are fine while working on the user's request"
metadata:
  type: feedback
---

Bash: no compound commands. No chained `&&`, `VAR=$(...)` capture, pipes, or multi-step
one-liners. One logical operation per Bash call.

MCP, web search and fetch: no per-turn limit. Make as many calls as the user's current request
needs. Stay on that request; no lookups it didn't ask for (see [[feedback-no-snooping]]).

**Why:** An old "one MCP / external read per turn" line came from a previous harness. Read as a
blanket rule, it stopped a search the user asked for after one call.

**How to apply:** Each count/grep/sed is its own Bash call. For a search or research request,
keep searching and fetching until it's answered, then report. Local file reads/writes in the
working dir may be grouped.
