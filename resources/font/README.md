# JetBrainsMono Nerd Font Mono MontyPatch

**AI-generated documentation. Verify against the script and upstream sources before use.**

MontyPatch adjusts the height of two Powerline caps in JetBrainsMono Nerd Font Mono Regular.
It keeps the upstream family name and appends `MontyPatch` so both versions can stay installed.

## Build and install

Use Python 3.11 or newer with XZ support. Install the single dependency in
[requirements.txt](requirements.txt) in your preferred environment. From the directory where
you want the font, run:

```sh
python3 ~/.dotfiles/resources/font/patch-monty-mono.py
```

The script downloads `JetBrainsMono.tar.xz` from [Nerd Fonts v3.5.1][release], checks its SHA-256
against the pinned digest and reads Regular in memory. It writes only
`JetBrainsMonoNerdFontMonoMontyPatch-Regular.ttf` in the **current working directory**.
An existing file is not overwritten.

Install that file with your system font manager. In Alacritty, set `family` under `[font.normal]`
to `"JetBrainsMono Nerd Font Mono MontyPatch"`. The script does not install fonts or change
terminal settings. Only Regular is built for now.

## What changes

The [Nerd Fonts patcher][scaling] adds vertical overlap to the [rounded caps][caps]. This script
centers their outlines (U+E0B4 and U+E0B6) at **99% of the font's line height**.
It keeps the horizontal overlap that [prevents visible seams][seams] and leaves the triangles
alone. See [rendering notes](NOTES.md) for the Alacritty issue and an alternative.

Before writing the file, the script reopens the generated font and checks the cap bounds and
horizontal coordinates, the other glyphs, the character map, glyph order and font metrics.
Those checks cannot tell whether the caps line up with the terminal's painted backgrounds.
Compare the same prompt at the font sizes and display scales you use with both fonts.

The generated font remains under the [SIL Open Font License 1.1][license]. If redistributing it,
retain the upstream copyright, license and attribution notices.

[release]: https://github.com/ryanoasis/nerd-fonts/releases/tag/v3.5.1
[scaling]: https://github.com/ryanoasis/nerd-fonts/blob/v3.5.1/font-patcher#L1522-L1538
[caps]: https://github.com/ryanoasis/nerd-fonts/blob/v3.5.1/font-patcher#L982-L986
[seams]: https://github.com/ryanoasis/nerd-fonts/pull/1551
[license]: https://github.com/ryanoasis/nerd-fonts/blob/v3.5.1/LICENSE
