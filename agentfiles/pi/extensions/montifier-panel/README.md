<!-- AI-generated. Verify against the code before trusting any claim here. -->
# Montifier panel

The Montifier panel sits at the top right of the visible transcript in regular and fullscreen
modes. It shares the footer's branch and status data but draws a plain box, not a second Powerline.
It covers the text beneath it without changing line wraps or taking keyboard focus.

* **Ctrl+L** cycles from Brief (the default) to Detailed, Hidden and back to Brief. Hidden
  removes the overlay so Pi can switch renderers in `/settings`, but keeps the shortcut active.
  `/montifier-panel` turns both the overlay and shortcut off;
  running the command again starts in Brief. Set `showShortcutHint` to `true` in `config.json`
  to show the next Ctrl+L action in the bottom border. Hiding the hint keeps the shortcut.
* **Vim mode** hides the panel temporarily. Leaving Vim mode restores the previous view. The
  panel stays within the transcript height so it doesn't cover the composer or a file review.
* **Brief** shows the working directory, branch, active memory projects (last wins), skills
  and MCP status. Pinned projects are bold. Long paths keep their identifying tail. When Pi
  supplies no MCP status, the panel counts servers with listed tools instead.
* **Detailed** adds Pi's context estimate, the local date and time of the last memory refresh,
  tool counts per MCP namespace and inlined note sizes. Refresh means the prompt memory was
  rebuilt, including on `/reload`, not that a note changed. Sizes are UTF-8 bytes of the note
  body in the prompt, not tokens or file sizes.
* **OpenAI** appears above the inlined notes in Detailed when [GPT therapy](../montifier-gpt-therapy/README.md#inspect-a-request)
  observes a request. It shows requested and reported model IDs, effort, verbosity and reasoning
  tokens. A model ID mismatch appears in red at the top. Use `/therapy-status` for HTTP details
  or when the panel is too short.

Both views count non-hidden tools in Pi's local catalog. The first redraw after three seconds
refreshes the count, as does the transition from Pi's MCP status to the server count. The panel
doesn't poll servers. Use `/mcp` to check sign-in; listing tools isn't a login test.

The panel mounts when `montifier-footer` supplies the TUI. Switching the panel off does not put
these fields back in the footer. Colors come from `ext.montifier-panel.*` in the Monty theme.
Use `/model` for the model picker; this setup frees Ctrl+L from it and the labeled-only tree
filter.
