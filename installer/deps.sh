#!/usr/bin/env bash
# Dependency list
# Author: Ali Hassani (@alihassanijr)
# NOTE: this should be sourced from ./dotfiles/

# Alacritty
source installer/dependencies/alacritty.sh
ensure_alacritty() {
  if [[ $IS_PERSONAL -eq 1 ]]; then
    configure_dependency "alacritty" "configure_alacritty"
  fi
}

# Autoconf
source installer/dependencies/autoconf.sh
ensure_autoconf() {
  check_and_install_dependency "autoconf" "$LOCALDIR/bin/autoconf" "install_autoconf"
}

# Automake
source installer/dependencies/automake.sh
ensure_automake() {
  check_and_install_dependency "automake" "$LOCALDIR/bin/automake" "install_automake"
}

# bash
source installer/dependencies/bash.sh
ensure_bash() {
  set -e
  check_and_install_dependency "bash" "$LOCALDIR/bin/bash" "install_bash"
}

# Bat
source installer/dependencies/bat.sh
ensure_bat() {
  set -e
  check_and_install_dependency "bat" "$LOCALDIR/bin/bat" "install_bat"
  configure_dependency "bat" "configure_bat"
}

# Brew
source installer/dependencies/brew.sh
ensure_brew() {
  check_and_install_dependency "brew" "$BREWDIR/bin/brew" "install_brew"
}

# clang-format
source installer/dependencies/clang-format.sh
ensure_clang_format() {
  check_and_install_dependency "clang-format" "$LOCALDIR/bin/clang-format" "install_clang_format"
}

# Claude Code
source installer/dependencies/claude.sh
ensure_claude() {
  check_and_install_dependency "claude" "$LOCALDIR/bin/claude" "install_claude"
}

# CMake
source installer/dependencies/cmake.sh
ensure_cmake() {
  check_and_install_dependency "cmake" "$LOCALDIR/bin/cmake" "install_cmake"
}

# cmatrix
source installer/dependencies/cmatrix.sh
ensure_cmatrix() {
  check_and_install_dependency "cmatrix" "$LOCALDIR/bin/cmatrix" "install_cmatrix"
}

# coreutils
source installer/dependencies/coreutils.sh
ensure_coreutils() {
  check_and_install_dependency "coreutils" "$LOCALDIR/extras/coreutils/bin/cp" "install_coreutils"
}

# Diff-so-fancy
source installer/dependencies/diff-so-fancy.sh
ensure_diff_so_fancy() {
  set -e
  check_and_install_dependency "diff-so-fancy" "$LOCALDIR/bin/diff-so-fancy" "install_diff_so_fancy"
  configure_dependency "diff-so-fancy" "configure_diff_so_fancy"
}

# fancy-smi
source installer/dependencies/fancy-smi.sh
ensure_fancy_smi() {
  # Depends on uv and the base python venv (ensure_uv).
  check_and_install_dependency "fancy-smi" "$PYTHON_BASE_VENV_DIR/bin/fancy-smi" "install_fancy_smi"
}

# Fzf
source installer/dependencies/fzf.sh
ensure_fzf() {
  check_and_install_dependency "fzf" "$FZF_DIR/.fzf/bin/fzf" "install_fzf"
}

# gettext
source installer/dependencies/gettext.sh
ensure_gettext() {
  check_and_install_dependency "gettext" "$LOCALDIR/bin/gettext" "install_gettext"
}

# Git
source installer/dependencies/git.sh
ensure_git() {
  # Don't build git from source yet;
  # TODO: figure out HTTPS remote cloning issue
  check_hard_dependency "git"
  #if [[ "$_OS_NAME" != "darwin" ]]; then
  #  # Apparently there is such a thing as an old git build
  #  # I.e. they don't automatically add your ssh ids to agent.
  #  # I'm not worried about mac, because git has always been
  #  # up to date. But I'm more worried about all of git's build
  #  # dependencies, and dealing with those on mac is like carving
  #  # a glazed ham with a plastic knife.
  #  check_and_install_dependency "git" "$LOCALDIR/bin/git" "install_git"
  #fi
}

# Git-lfs
source installer/dependencies/git-lfs.sh
ensure_git_lfs() {
  check_and_install_dependency "git-lfs" "$LOCALDIR/bin/git-lfs" "install_git_lfs"
}

# gnu awk
source installer/dependencies/gnu-awk.sh
ensure_gnu_awk() {
  check_and_install_dependency "awk" "$LOCALDIR/bin/awk" "install_gnu_awk"
}

# gnu grep
source installer/dependencies/gnu-grep.sh
ensure_gnu_grep() {
  check_and_install_dependency "grep" "$LOCALDIR/bin/grep" "install_gnu_grep"
}

# gnu sed
source installer/dependencies/gnu-sed.sh
ensure_gnu_sed() {
  check_and_install_dependency "sed" "$LOCALDIR/bin/sed" "install_gnu_sed"
}

# Htop
source installer/dependencies/htop.sh
ensure_htop() {
  set -e
  check_and_install_dependency "htop" "$LOCALDIR/bin/htop" "install_htop"
  configure_dependency "htop" "configure_htop"
}

# jq
source installer/dependencies/jq.sh
ensure_jq() {
  check_and_install_dependency "jq" "$LOCALDIR/bin/jq" "install_jq"
}

# LSD
source installer/dependencies/lsd.sh
ensure_lsd() {
  check_and_install_dependency "lsd" "$LOCALDIR/bin/lsd" "install_lsd"
}

# Make
source installer/dependencies/make.sh
ensure_make() {
  check_and_install_dependency "make" "$LOCALDIR/bin/make" "install_make"
}

# M4
source installer/dependencies/m4.sh
ensure_m4() {
  check_and_install_dependency "m4" "$LOCALDIR/bin/m4" "install_m4"
}

# NCurses
source installer/dependencies/ncurses.sh
ensure_ncurses() {
  check_and_install_dependency "ncurses" "$NCDIR/bin/ncursesw6-config" "install_ncurses"
}

# Node
source installer/dependencies/node.sh
ensure_node() {
  check_and_install_dependency "node" "$LOCALDIR/bin/node" "install_node"
}

# parallel
source installer/dependencies/parallel.sh
ensure_parallel() {
  check_and_install_dependency "parallel" "$LOCALDIR/bin/parallel" "install_parallel"
}

# Pi
source installer/dependencies/pi.sh
ensure_pi() {
  check_and_install_dependency "pi" "$LOCALDIR/bin/pi" "install_pi"
}

# pkg-config
source installer/dependencies/pkg_config.sh
ensure_pkg_config() {
  check_and_install_dependency "pkg-config" "$LOCALDIR/bin/pkg-config" "install_pkg_config"
}

# Ripgrep
source installer/dependencies/rg.sh
ensure_rg() {
  check_and_install_dependency "rg" "$LOCALDIR/bin/rg" "install_rg"
}

# Tmux
source installer/dependencies/tmux.sh
ensure_tmux() {
  set -e
  check_and_install_dependency "tmux" "$LOCALDIR/bin/tmux" "install_tmux"
  configure_dependency "tmux" "configure_tmux"
}

# Tre
source installer/dependencies/tre.sh
ensure_tre() {
  check_and_install_dependency "tre" "$LOCALDIR/bin/tre" "install_tre"
}

# Vim
source installer/dependencies/vim.sh
ensure_vim() {
  set -e
  check_and_install_dependency "vim" "$LOCALDIR/bin/vim" "install_vim"
  configure_dependency "vim" "configure_vim"
}

# Vifm
source installer/dependencies/vifm.sh
ensure_vifm() {
  set -e
  check_and_install_dependency "vifm" "$LOCALDIR/bin/vifm" "install_vifm"
  configure_dependency "vifm" "configure_vifm"
}

# watch
source installer/dependencies/watch.sh
ensure_watch() {
  check_and_install_dependency "watch" "$LOCALDIR/bin/watch" "install_watch"
}

# wget
source installer/dependencies/wget.sh
ensure_wget() {
  check_and_install_dependency "wget" "$BREWDIR/bin/wget" "install_wget"
}

# uv
source installer/dependencies/uv.sh
ensure_uv() {
  set -e
  check_and_install_dependency "uv" "$LOCALDIR/bin/uv" "install_uv"
  # NOTE: preconfigure_dependency runs even when BUILD_ONLY
  preconfigure_dependency "uv" "preconfigure_uv"
}

# Zathura
source installer/dependencies/zathura.sh
ensure_zathura() {
  set -e
  if [[ $IS_PERSONAL -eq 1 ]]; then
    check_and_install_dependency "zathura" "$BREWDIR/bin/zathura" "install_zathura"
    configure_dependency "zathura" "configure_zathura"
  fi
}

# ZSH
source installer/dependencies/zsh.sh
ensure_zsh() {
  set -e
  check_and_install_dependency "zsh" "$LOCALDIR/bin/zsh" "install_zsh"
  configure_dependency "zsh" "configure_zsh"
}
