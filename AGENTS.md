<!-- AI-generated. Verify against the code before trusting any claim here. -->
# AGENTS.md

Map and rules for anyone (human or agent) editing this repo.
The repo must live at `~/.dotfiles`; every symlink the installer creates points back into it.

## Layout

| Path | What it is | Where it lands |
|------|------------|----------------|
| `install.sh` | Entry point. Run via `make` / `make install`. | |
| `installer/` | Installer library, sourced by `install.sh`. | |
| `rcfiles/<program>/X` | Single rc files. | `~/.X` |
| `config/<program>/` | Config directories. | `~/.config/<program>`; vim `~/.vim`, vifm `~/.vifm` |
| `scripts/` | Standalone executables (`vif`, `4w`, `sagent`). | copied to `$LOCALDIR/bin` |
| `agentfiles/pi/` | Pi configuration; see `agentfiles/pi/README.md`. | `~/.pi/agent` |
| `resources/` | Fonts, screenshots, macOS notes, `zprofile.mac`. | |
| `Makefile` | `install` (default), `check` (syntax-check all `*.sh`), `test-pi`. | |

### Programs

Built or fetched into `$PROGRAMS_PATH`, default `~/.programs/<distro>_<arch>`. Nothing needs sudo.

- `.local/` (`$LOCALDIR`): binaries, libs, man pages. Everything built from source installs here.
- `.ncurses/` (`$NCDIR`): ncursesw, kept separate; tmux and vim build against it.
- `.brew/`: homebrew, only for the few brew-only tools (wget, zathura).
- `.uv-python/`, `.python-base/`: uv-managed pythons and the base venv commonrc activates.
- `.fzf/`: fzf.

`rcfiles/common/commonrc` computes the same path as `LOCAL_HOME_PATH` and puts these on `PATH`,
`LD_LIBRARY_PATH`, `MANPATH`. Before building, `install.sh` strips brew from `PATH`: brew's
pkg-config conflicts with ours.

### Installer

- `prolog.sh`: globals. `THISDIR`, `HOMEDIR`, `PROGRAMS_PATH`, `LOCALDIR`, `NCDIR`, `BREWDIR`,
  `PYTHON_BASE_VENV_DIR`, `NUM_WORKERS`, `BUILD_ONLY`, `IS_PERSONAL` (default 1 on mac, else 0).
- `utils.sh`: helpers. `check_and_install_dependency NAME PATH INSTALL_FN` skips when `PATH` exists,
  else prompts and calls `INSTALL_FN`. `configure_dependency` skips `BUILD_ONLY` and programs
  missing from `PATH` and `$BREWDIR/bin` (except GUI-only Alacritty). `preconfigure_dependency`
  skips neither. `fetch_package` (mirrors, wget then curl), `build_tmpdir`,
  symlink helpers `link_file` / `link_directory` / `link_to_home`, and `link_bin` (copy, not link).
- `deps.sh`: one `ensure_<program>` per program; sources `dependencies/<program>.sh`.
- `dependencies/<program>.sh`: pinned version, `install_<program>` (build from source into
  `$LOCALDIR`, or fetch a prebuilt binary per OS/arch), optional `configure_<program>` that links
  that program's rcfiles/config.
- `configs.sh`: `link_*` for things not tied to one program: commonrc, bashrc, inputrc, colors,
  gitconfig, custom scripts.
- `check.sh`: `make check`. Runs `<shell> -n` on every `*.sh`, shell picked from the shebang.
- `colors.sh`, `logo.sh`: output helpers, banner.
- `permissions.sh`: `make_private_dir` (700), `make_private_dir_private_files` (recursive 700/600),
  `make_private_file` (600). All follow symlinks and skip missing paths. `fix_permissions` calls
  them on the dotfiles, program trees, `~/.config`, agent dirs, `~/.ssh`, etc.

Order in `install.sh` matters: git, brew, uv first; then build tools; ncurses; utilities; then
everything else. Programs configure during their `ensure_*` step. Shared config linking runs last
and only when `BUILD_ONLY != 1`.

### rcfiles

- `common/commonrc` → `~/.commonrc`. Shared by bash and zsh: paths, venv, aliases, functions.
- `bash/bashrc` → `~/.bashrc2`. The installer appends one source line to `~/.bashrc`; it never
  overwrites it.
- `zsh/zshrc` → `~/.zshrc`. Sources `config/zsh/` (mini-omz, agnoster-ext, highlight colors).
- `tmux/tmux.conf` (remote) or `tmux/tmux.personal.conf` (`IS_PERSONAL`) → `~/.tmux.conf`.
- `vim/vimrc` → `~/.vimrc`. `git/`, `input/`, `colors/` (base16, vivid-generated lscolors), `vifm/`.

Machine-local overrides, gitignored, linked only if present: `common/commonrc-pre`, `-mid`,
`-post` (sourced at top, after PATH setup, at end), `git/gitconfig-local`, `vim/vimrc-local`.

### config

`config/vim/pack-large/` is gitignored. Large vim plugins (vim-polyglot, vimtex) are downloaded by
`configure_vim` with a pinned sha256; everything else under `config/vim/pack` is tracked.

## Adding a program

1. `installer/dependencies/<name>.sh`: pin the version, write `install_<name>`, and
   `configure_<name>` if it has config to link.
2. `installer/deps.sh`: `source` it and add `ensure_<name>`.
3. `install.sh`: call `ensure_<name>` after its dependencies.
4. Its rc files go in `rcfiles/<name>/`, config dirs in `config/<name>/`.

## Rules

### Never run anything here; ask first

Everything in this repo exists to mutate `$HOME`, `$PROGRAMS_PATH`, or a live shell. Unless the
user says so in the current request, do not run: `install.sh` or `make` (any target), any
`ensure_*` / `install_*` / `configure_*`, builds of any kind, the programs this repo installs
(`tmux` above all: not even a throwaway `-L` socket), state-changing git (`add`, `commit`,
`checkout`, `stash`, `reset`, ...), or anything else that could break the user's session. Edit
files, then stop and report. Unsure whether something is safe: ask.

### Reuse installer helpers

Before writing a raw `chmod`, `ln`, `cp`, `mkdir`, or `wget`/`curl` in the installer, look for the
helper that already does it: `make_private_dir`, `make_private_dir_private_files`,
`make_private_file` (`permissions.sh`); `link_file`, `link_directory`, `link_to_home`, `link_bin`,
`fetch_package`, `build_tmpdir`, `program_exists`, `ask_yn` (`utils.sh`). Fits: call it. Almost
fits (e.g. needs a recursive chmod): propose extending the helper and wait. Never drop a one-off
beside an existing helper; it bypasses the helper's guards and leaves two ways of doing one thing.

### tmux: never invoke it

The user works inside a live tmux session; any `tmux` command, including a throwaway server on a
separate `-L` socket, can interfere with it. Check `rcfiles/tmux/*` and `config/tmux/` against the
man page or source of the pinned build (see below), or hand the user the command to run
themselves. Mark anything unverified as such.

### Personal data: placeholder, never look it up

Email, handles, keys, hostnames, account IDs belong in the gitignored machine-local files
(`git/gitconfig-local`, `common/commonrc-{pre,mid,post}`, `vim/vimrc-local`). Never pull them from
`git log`, env, shell history, or other files to fill a config. Write a placeholder
(`#email = you@example.com`) and ask the user to fill it in.

### Config options: check against the pinned version

Each program's version is pinned in `installer/dependencies/<program>.sh`, sometimes as a fork tag
(see `tmux.sh`). When checking whether an option, flag, or syntax is valid, read the man page or
source at that tag, not the latest docs or the default branch.

### Temporary Pi file-tool path guard

Pi 1.11 changed which file a path names. `@gotgenes/pi-permission-system` 53.0.0 and 56.0.0
still check the old spelling. `agentfiles/pi/extensions/paranoia-blues/temporary-path-guard.ts`
blocks ambiguous path arguments and suppresses the corresponding edit preview read, which Pi
starts before `tool_call`. It skips Pi 1.10.0. It does not filter directory contents or matches.

Remove the guard after upgrading the engine and verifying its path and external-directory checks
agree with the pinned Pi for `read`, `edit`, `write`, `grep`, `find` and `ls`. Check leading `@`,
whitespace, file URLs, and alternate spellings (including cwd and home expansion). `write` must
use the literal spelling. Remove the module, its registration and `VERSION` import in the
adjacent `index.ts`, `agentfiles/pi/tests/paranoia-blues-temporary-path-guard.test.ts` and
this section together.

### Conditional sourcing: explicit `if` only

```sh
# WRONG: status 1 when the file is absent. As the last line of an rc file, `source ~/.commonrc`
# itself returns 1, and `source ~/.commonrc && cmd` (what _ssh_commonrc runs) never runs cmd.
[ -f $HOME/.commonrc-post ] && source $HOME/.commonrc-post

# RIGHT
if [[ -f $HOME/.commonrc-post ]]; then
  source $HOME/.commonrc-post
fi
```

Applies to every shell rc file under `rcfiles/` and every optional hook, existing or new.
