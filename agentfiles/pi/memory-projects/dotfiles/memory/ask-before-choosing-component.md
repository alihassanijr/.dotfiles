---
name: ask-before-choosing-component
description: "If several components could own a feature, explain the tradeoffs and ask first."
metadata:
  type: feedback
---

When a dotfiles feature could live in several components, ask which should own it before
implementing it.

**Why:** Where a setting is applied determines which programs and sessions it affects.

**How to apply:** Name the viable choices and their practical effects, then wait for a decision.
For example, a terminal-wide color change also affects shells and editors, while an application
can change its own colors without changing the terminal defaults.
