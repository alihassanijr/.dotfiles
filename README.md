# Ali's .dotfiles

```
▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
    *  *  *  *  *  *
      *  *  *  *  *                 █████  ██      ██ ██ ███████
    *  *  *  *  *  *               ██   ██ ██      ██    ██
      *  *  *  *  *                ███████ ██      ██    ███████
    *  *  *  *  *  *               ██   ██ ██      ██         ██
      *  *  *  *  *                ██   ██ ███████ ██    ███████
    *  *  *  *  *  *

   ██████╗  ██████╗ ████████╗███████╗██╗██╗     ███████╗███████╗
   ██╔══██╗██╔═══██╗╚══██╔══╝██╔════╝██║██║     ██╔════╝██╔════╝
   ██║  ██║██║   ██║   ██║   █████╗  ██║██║     █████╗  ███████╗
   ██║  ██║██║   ██║   ██║   ██╔══╝  ██║██║     ██╔══╝  ╚════██║
   ██████╔╝╚██████╔╝   ██║   ██║     ██║███████╗███████╗███████║
   ╚═════╝  ╚═════╝    ╚═╝   ╚═╝     ╚═╝╚══════╝╚══════╝╚══════╝

                                                alihassanijr.com
▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄
▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄
```

Programs I need, locked to exact versions I need, cross-platform, runnable on (almost) anything.
I'm talking from Pis to DGXes, to salvaged old laptops to NVL72s, they haven't failed me for 5+
years.

Configs for said programs, rc files, and other helpers.

Rest of readme is AI-generated, pinch of coarse kosher salt needed.

![Preview on macOS](resources/screenshots/preview-mac.png)

## PREREQUISITES

Obviously `git`, basic c/c++ compiler, `tar` (with `xz-utils`), `curl`, `zip`/`unzip`.

## RUN

Read Makefile and just run `install.sh`. You don't need `make` to build.

```
make
make WORKERS=8 install
```

## KNOBS

- `WORKERS=N` — build parallelism. Default 1.
- `BUILD_ONLY=1` — build programs only, no linking config/rc files. Brew-only tools skipped.
- `PROGRAMS_PATH=dir` — where tools go. Default `~/.programs/<distro-or-os>_<arch>`.
- `IS_PERSONAL=1`: run on personal devices that need the personal tmux config, terminal emulator config, pdf viewer, latex. Default is 1 on mac devices, otherwise 0.

## PROGRAMS

- Built from source: make, m4, autoconf, automake, pkg-config, ncurses, gettext, coreutils, gnu-awk, gnu-grep, gnu-sed, watch, cmake, parallel, clang-format, tmux, vim, vifm, bash, zsh, htop, cmatrix.
- Grabbed prebuilt (binary/dist): uv, fzf, bat, lsd, rg, tre, git-lfs, diff-so-fancy, node, pi.
- Brew only (skip in BUILD_ONLY): wget, zathura.

## RESOURCES

**Alacritty font (macOS and Linux):** [JetBrainsMono Nerd Font Mono, Nerd Fonts v3.5.1](https://github.com/ryanoasis/nerd-fonts/releases/download/v3.5.1/JetBrainsMono.tar.xz).
Extract the archive and install the `JetBrainsMonoNerdFontMono-` Regular, Bold, Italic, and
BoldItalic `.ttf` files. Both Alacritty configs select this family; `resources/fonts.zip`
contains the older Hack font, not JetBrains Mono.

## LICENSE

Original work in this repository is licensed under [MITNC-1.0](LICENSE).
Bundled third-party code retains its own licenses and notices.

## NOTICE
Use at your own risk.
I maintain this project specifically for myself.
