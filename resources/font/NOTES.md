# JetBrainsMono Nerd Font Mono MontyPatch: rounded Powerline caps in Alacritty

**AI-generated notes. Verify against the linked sources and the target display before acting.**

[MontyPatch](../resources/font/README.md) centers the two rounded caps in JetBrainsMono Nerd
Font Mono Regular at **99% of the font's line height**. This is a compromise, not a guarantee
of pixel alignment at all zoom levels. No Alacritty patch or terminal-wide offset is required.

## What we observed

* The caps sometimes start about a pixel above the colored ribbon and leave a gap below it.
  This also happens locally. Display scale and font size affect how visible it is; SSH is not
  required to reproduce it.
* At 50% the caps visibly shrank, confirming that changing the font affects these glyphs.
  At 100% the alignment problem was still visible. Neither observation establishes exactly
  how Alacritty positions the caps.

## Why the numbers differ

* [Nerd Fonts v3.5.1][caps] gives the filled caps `` (U+E0B6) and `` (U+E0B4) a 6% overlap.
  That [horizontal overlap][seams] hides faint seams at the straight edge. The patcher limits
  the [vertical overlap][scale] to 1% total, targeting about 101% of nominal line height.
* [Our patcher](../resources/font/patch-monty-mono.py) uses `hhea.ascent - hhea.descent` as
  100%. It maps the original outline's minimum and maximum Y coordinates to the centered 99%
  interval, rounded to whole font units. It preserves X coordinates, advance widths, line
  metrics and the other glyphs. It does not shrink the already oversized caps by just 1%.
* [Alacritty #9125][issue] describes the distinction: the built-in renderer handles U+E0B0
  through U+E0B3, including our triangle ``, but the request to add rounded caps was
  [declined for now][decision]. In [zshock](../config/zsh/zshock.zsh-theme), the adjacent
  rectangle is a cell background, not a glyph. [Nerd Fonts #1629][pixels] explains why the
  two can disagree at some sizes. Pixel rounding is a plausible cause here, not a confirmed
  diagnosis of the installed Alacritty build.

## Alternative: shift the caps down

If the top protrudes by the same amount as the gap below, the problem is position, not height.
Compare a separate font with both Y bounds lowered equally, keeping the height and horizontal
geometry fixed. Check the straight edge against the adjacent background at both affected and
unaffected zoom levels. A fixed offset in font units is not a fixed pixel offset and could make
other sizes worse. This adjustment is **not** part of the 99% build.

[caps]: https://github.com/ryanoasis/nerd-fonts/blob/v3.5.1/font-patcher#L982-L986
[scale]: https://github.com/ryanoasis/nerd-fonts/blob/v3.5.1/font-patcher#L1522-L1538
[seams]: https://github.com/ryanoasis/nerd-fonts/pull/1551
[issue]: https://github.com/alacritty/alacritty/issues/9125
[decision]: https://github.com/alacritty/alacritty/issues/9125#issuecomment-7462561030
[pixels]: https://github.com/ryanoasis/nerd-fonts/issues/1629
