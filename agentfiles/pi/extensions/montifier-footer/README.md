<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Footer

One Powerline-style line in place of Pi's built-in three:

```text
MODE > MCP > memory >      < session name >      < directory < branch < model < thinking < context
```

- Left: the texts extensions set with `ctx.ui.setStatus()`, the permission mode first, then
  pending permission reviews. With the `monty` theme the mode is green for `MANUAL`, purple for
  `AUTO-EDIT` and red for `AUTO-RUN`; `(OFF)` after an automatic mode means the engine has not
  taken paranoia-blues' reviewer, so every ask goes to you. Selected memory projects appear as
  `▤ mem:`, pinned ones in bold.
- Middle: the session name, if set (`/name`), centered in the gap between the two sides.
- Right: where the session runs and what it runs on: directory, Git branch, model, thinking
  level, context meter. No token counts, no cost. The context meter turns amber at 70% and red
  at 90%.

The arrows point toward the center. A line too narrow for both sides drops the session name
first, then parts of the right side, the directory first; long paths shorten from the left. If
nothing else fits, the pending permission status takes priority.
