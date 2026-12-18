<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Themes

`monty.json`: OG Blue / OG Red on the Vim GitHub Dark palette. Selected by `"theme": "monty"` in
`../settings.json`; linked to `~/.pi/agent/themes/monty.json`.

Extension colors live under `vars`, not Pi's closed `colors` map, named
`ext.<extension>.<role>`. For example, `extensionColor(theme, "montifier.review.frame",
"warning")` from `../shared/theme.ts` reads `ext.montifier.review.frame` (a color or a variable
reference) and falls back to Pi's `warning`. Palette variables used only inside the theme can
sit beside them under `vars`.

Use `/reload` to apply changes, including the terminal canvas Montifier sets
([`extensions/montifier/README.md`](../extensions/montifier/README.md)).
