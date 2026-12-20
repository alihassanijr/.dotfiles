<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Footer

One Powerline-style line in place of Pi's built-in three:

```text
MODE > session name > pending reviews >      ━━━< ★ >━━━      < model < thinking < context
```

* Left: permission mode, session name (`/name`), pending permission reviews and other statuses.
  `MANUAL` uses white text on deep blue, `AUTO-EDIT` dark blue on silver gray and `AUTO-RUN`
  white on burgundy. `(OFF)` means the reviewer hasn't registered.
* Center: the same dark navy band in every mode, with a white star on blue flanked by red
  and white stripes. The star stays centered in the pane when possible. Only spare space is
  used: the stripes disappear first, then the star.
* Right: model, thinking level and a context meter with `40% · 200k` inside it. The left tip
  and rounded right cap match the fill: mint, amber at 70%, red at 90%. The label is navy
  over the fill and white over the slate blue track. Narrow panes keep the label without the
  graphic. If nothing else fits, the pending permission status takes priority.

The blue session block and red model and thinking blocks stay the same across modes.
The footer palette lives in `ext.montifier-footer.*` in `../../themes/monty.json`.

The [Montifier panel](../montifier-panel/README.md) shows memory, MCP, directory and Git branch.
These stay out of the footer even when the panel is hidden or off.
