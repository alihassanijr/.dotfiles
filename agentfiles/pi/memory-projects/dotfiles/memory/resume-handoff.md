---
name: resume-handoff
description: "Use the live checkout and preserve terminal behavior when changing fonts and key handling."
metadata:
  type: reference
---

Work in `~/.dotfiles`. Re-read the live files before editing; an older checkout is not evidence
of what is installed. Leave installation, live terminal checks and commits to the user.

- Keep JetBrains Mono and Powerline symbols. Check the personal battery icons against the Nerd
  Fonts release linked in the README before changing fonts. The eight updated glyphs still
  need a visual check.
- Both tmux profiles request extended keys in CSI-u format. Shift+Enter still submitted instead
  of inserting a newline after a config reload and reattach. Diagnosis is deferred. Do not
  restart a live server to test it.
- Preserve the literal carriage return in the Finder `Icon` patterns in `.gitignore` and
  `rcfiles/git/gitignore`. Normalizing it into a newline breaks the character class.
