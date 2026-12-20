#!/usr/bin/env bash
# Installer script utilities
# Author: Ali Hassani (@alihassanijr)


assert_dotfiles_in_home() {
  if [[ ! -d $THISDIR ]]
  then
      err "Please place .dotfiles in $HOME"
      exit 1
  fi
}

program_path() {
  # Print the resolved path of the given program (empty if not found).
  # Uses `command` rather than `which`, since `which` isn't guaranteed to exist.
  command -v "$1"
}

program_exists() {
  # Return success if the given program is on PATH.
  program_path "$1" >/dev/null 2>&1
}

ask_yn() {
  # Prompt "<question> [y/n]: " (bold cyan question, green y, red n) and read
  # the answer into REPLY.
  read -p "${_C_BOLD}${_C_CYAN}$1${_C_RESET} [${_C_GREEN}y${_C_RESET}/${_C_RED}n${_C_RESET}]: " -r
  echo ""
}

fetch_package() {
  # Download a file, trying each mirror in order until one works.
  # Usage: fetch_package <output_file> <url> [more_urls...]
  # Prefers wget; falls back to curl (e.g. while bootstrapping wget itself).
  local OUTFILE=$1
  shift
  local DLURL
  for DLURL in "$@"; do
    echo "Fetching $DLURL"
    if program_exists wget; then
      wget --tries=3 --timeout=30 "$DLURL" -O "$OUTFILE" && return 0
    else
      curl -fL --retry 3 --connect-timeout 30 -o "$OUTFILE" "$DLURL" && return 0
    fi
    warn "Mirror failed, trying next: $DLURL"
  done
  err "ERROR: all mirrors failed for $OUTFILE"
  return 1
}

verify_sha256() {
  # Usage: verify_sha256 <file> <expected_hash>
  local FILE=$1
  local EXPECTED=$2
  local ACTUAL
  if program_exists shasum; then
    ACTUAL=$(shasum -a 256 "$FILE" | awk '{print $1}')
  elif program_exists sha256sum; then
    ACTUAL=$(sha256sum "$FILE" | awk '{print $1}')
  else
    echo "No sha256 tool (shasum/sha256sum) found; cannot verify $FILE."
    return 1
  fi
  if [[ "$ACTUAL" != "$EXPECTED" ]]; then
    echo "Hash mismatch for $FILE"
    echo "  expected: $EXPECTED"
    echo "  actual:   $ACTUAL"
    return 1
  fi
}

build_tmpdir() {
  # Create and print a fresh build temp dir. Under BUILD_ONLY (containerized builds
  # that ship the tree) use an OS-generated tmp dir to avoid conflicts and keep
  # $THISDIR clean; otherwise reset a predictable local dir under $THISDIR.
  local NAME=$1
  if [[ -z "$NAME" ]]; then
    err "build_tmpdir: missing name" >&2
    return 1
  fi
  local DIR
  if [[ "$BUILD_ONLY" -eq 1 ]]; then
    DIR=$(mktemp -d) || {
      err "build_tmpdir: mktemp -d failed for $NAME" >&2
      return 1
    }
  else
    DIR="$THISDIR/tmp_$NAME"
    rm -rf "$DIR" && mkdir -p "$DIR" || {
      err "build_tmpdir: failed to prepare $DIR" >&2
      return 1
    }
  fi
  echo "$DIR"
}

require_gcc17_pin() {
  # Return success on distros whose compiler's default C standard breaks older sources we
  # build (so far: pkg-config's bundled glib, m4's bundled gnulib, ncurses). Callers then add
  # -std=gnu17 to their CFLAGS. Currently: Ubuntu 26 and later.
  [[ $DISTRO_NAME =~ ^ubuntu_([0-9]+)$ ]] && (( 10#${BASH_REMATCH[1]} >= 2600 ))
}

require_cstdint_include() {
  # Return success on distros whose C++ standard library no longer provides <cstdint>
  # indirectly, breaking older sources we build that rely on it (so far: LLVM 18's
  # llvm/ADT/SmallVector.h, built for clang-format). Callers then add -include cstdint to
  # their CXXFLAGS. Currently: Ubuntu 26 and later.
  [[ $DISTRO_NAME =~ ^ubuntu_([0-9]+)$ ]] && (( 10#${BASH_REMATCH[1]} >= 2600 ))
}

remove_brew_from_path() {
  # Drop every PATH entry that mentions brew. Shows the current PATH with the
  # doomed entries in red, then the resulting PATH, and waits for ENTER before
  # exporting it.
  local ENTRIES ENTRY SHOWN="" KEPT=""
  IFS=: read -ra ENTRIES <<< "$PATH"
  for ENTRY in "${ENTRIES[@]}"; do
    if [[ $ENTRY == *brew* ]]; then
      SHOWN="$SHOWN${SHOWN:+:}${_C_RED}${ENTRY}${_C_RESET}"
    else
      SHOWN="$SHOWN${SHOWN:+:}${ENTRY}"
      KEPT="$KEPT${KEPT:+:}${ENTRY}"
    fi
  done
  if [[ -z $KEPT ]]; then
    err "ERROR: every PATH entry mentions brew; nothing would be left."
    exit 1
  fi
  echo "Current PATH (entries in red will be removed):"
  echo "  $SHOWN"
  echo ""
  echo "New PATH:"
  echo "  $KEPT"
  echo ""
  echo "Press ENTER to confirm"
  read
  export PATH=$KEPT
}

check_soft_dependency() {
  local DEP_NAME=$1         # dependency name

  if program_exists "$DEP_NAME"; then
    ok "$DEP_NAME is installed at $(program_path "$DEP_NAME")"
  else
      warn "$DEP_NAME was not found on this system. It's a soft dependency."
  fi
}

check_hard_dependency() {
  local DEP_NAME=$1         # dependency name

  if program_exists "$DEP_NAME"; then
    ok "$DEP_NAME is installed at $(program_path "$DEP_NAME")"
  else
      err "$DEP_NAME was not found on this system, and it is a hard dependency. "
      err "Please install it before proceeding."
      exit 1
  fi
}

check_and_install_hard_dependency() {
  local DEP_NAME=$1         # dependency name
  local INSTALL_FUNCTION=$2 # if it doesn't exist, prompt install and call this function if responded yes

  if program_exists "$DEP_NAME"; then
    ok "$DEP_NAME is installed at $(program_path "$DEP_NAME")"
  else
      echo "Local $DEP_NAME was not found. It is recommended that you install locally."
      echo "Note: this does not require sudo; just build tools."
      if [[ "$BUILD_ONLY" -eq 1 ]]; then
        REPLY="y"
      else
        ask_yn "Install $DEP_NAME?"
      fi
      if [[ $REPLY =~ ^[Yy]$ ]]
      then
          echo "Installing $DEP_NAME"
          $INSTALL_FUNCTION || {
            err "$DEP_NAME install failed"
            if [[ "$BUILD_ONLY" -eq 1 ]]; then
              exit 1
            fi
            return 1
          }
          ok "$DEP_NAME installed"
      fi
  fi
}

check_and_install_dependency() {
  local DEP_NAME=$1         # dependency name
  local LOCAL_PATH=$2       # expect to find this path, otherwise we will assume it doesn't exist
  local INSTALL_FUNCTION=$3 # if it doesn't exist, prompt install and call this function if responded yes

  if [[ -f $LOCAL_PATH ]]; then
      ok "$DEP_NAME was found locally; skipping..."
  else
      echo "Local $DEP_NAME was not found. It is recommended that you install locally."
      echo "Note: this does not require sudo; just build tools."
      if [[ "$BUILD_ONLY" -eq 1 ]]; then
        REPLY="y"
      else
        ask_yn "Install $DEP_NAME?"
      fi
      if [[ $REPLY =~ ^[Yy]$ ]]
      then
          echo "Installing $DEP_NAME"
          $INSTALL_FUNCTION || {
            err "$DEP_NAME install failed"
            if [[ "$BUILD_ONLY" -eq 1 ]]; then
              exit 1
            fi
            return 1
          }
          ok "$DEP_NAME installed"
      fi
  fi
}

preconfigure_dependency() {
  local DEP_NAME=$1               # dependency name
  local CONFIGURATION_FUNCTION=$2 # function to call
  echo "Pre-configuring $DEP_NAME..."
  $CONFIGURATION_FUNCTION
}

configure_dependency() {
  local DEP_NAME=$1               # dependency name
  local CONFIGURATION_FUNCTION=$2 # function to call
  if [[ "$BUILD_ONLY" -eq 1 ]]; then
    dim "BUILD_ONLY set; skipping configuration of $DEP_NAME"
    return 0
  fi
  # Alacritty can be a GUI-only install. Include Brew for this lookup, not for builds.
  if [[ "$DEP_NAME" != "alacritty" ]] &&
      ! PATH="$PATH:$BREWDIR/bin" program_exists "$DEP_NAME"; then
    dim "$DEP_NAME not installed; skipping configuration."
    return 0
  fi
  echo "Configuring $DEP_NAME..."
  $CONFIGURATION_FUNCTION
}

# update_json SRC DST [SECTION]: recursively update DST from SRC, preserving unrelated keys.
# If specified, SECTION must be an object in SRC and, when present, in DST.
update_json() (
  local SRC=$1 DST=$2 SECTION=${3:-}
  local BASE=$DST ACTION=Updated JSON_TEMP_FILE

  if ! program_exists jq; then
    err "Cannot update $DST: jq is required." >&2
    return 1
  fi

  if [[ ! -f $SRC || ( ( -e $DST || -L $DST ) && ! -f $DST ) ]]; then
    err "Cannot update $DST from $SRC: expected regular files, not directories or broken links." >&2
    return 1
  fi

  if [[ -L $DST ]]; then
    ACTION="Converted symlink to local file:"
  elif [[ ! -e $DST ]]; then
    BASE=$SRC
    ACTION=Created
  fi

  # Stage beside the destination. Renaming replaces a legacy link, never its target.
  JSON_TEMP_FILE=$(mktemp "$DST.tmp.XXXXXXXX") || return 1
  trap 'rm -f "$JSON_TEMP_FILE"' EXIT

  if ! jq -n --slurpfile base "$BASE" --slurpfile ref "$SRC" \
      --arg section "$SECTION" --arg action "$ACTION" '
    def config:
      if length != 1 or (.[0] | type) != "object" then error("expected one JSON object")
      else .[0] end;

    ($base | config) as $old |
    ($ref | config) as $patch |

    if $section != "" and (
      ($patch[$section] | type) != "object" or
      (($old | has($section)) and ($old[$section] | type) != "object")
    )
    then error("expected an object for \($section)")
    else $old * $patch | select($action != "Updated" or . != $old) end
  ' > "$JSON_TEMP_FILE"; then
    err "Failed to update $DST from $SRC. Left it untouched." >&2
    return 1
  fi

  if [[ ! -s $JSON_TEMP_FILE ]]; then
    dim "$DST already up to date."
    return 0
  fi

  mv -f "$JSON_TEMP_FILE" "$DST" || return 1
  trap - EXIT

  ok "$ACTION $DST (from $SRC)"
)

# Symlink helpers
# -----------------------------------------------------------------------------
# Foolproof symlinking of a config/rc file or directory from the dotfiles into
# its destination (usually somewhere under $HOME). Common edge cases:
#   - DST is already a symlink to SRC -> skip (idempotent re-runs)
#   - DST exists (real file/dir, or a symlink to something else) -> ask before
#     removing it
#   - DST does not exist -> just create the symlink
# _link_path does the work; link_file / link_directory wrap it and sanity-check
# that SRC is the kind of thing the caller expects.

_link_path() {
  local KIND=$1 # "file" or "directory"; for messages only
  local SRC=$2  # source (inside the dotfiles)
  local DST=$3  # destination to create the symlink at

  # Already linked correctly? Nothing to do.
  if [[ -L $DST ]]; then
    local CURRENT_TARGET
    CURRENT_TARGET="$(readlink "$DST")"
    if [[ "$CURRENT_TARGET" == "$SRC" ]]; then
      dim "$DST is already pointing to $SRC, skipping..."
      return 0
    fi
  fi

  # Anything already at DST (wrong symlink, broken symlink, real file/dir) has
  # to go before we can link. Confirm with the user first.
  if [[ -e $DST || -L $DST ]]; then
    echo "$DST already exists and is not a symlink to $SRC."
    if [[ "$BUILD_ONLY" -eq 1 ]]; then
      REPLY="y"
    else
      read -p "Remove $DST and link it to $SRC? [y/n]: " -r
      echo ""
    fi
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
      warn "WARNING: refused to remove $DST; cannot link $SRC."
      return 0
    fi
    rm -rf "$DST"
  fi

  echo "Linking $KIND: symlink $SRC to $DST"
  ln -s "$SRC" "$DST"
}

link_file() {
  local SRC=$1 # source file (inside the dotfiles)
  local DST=$2 # destination to create the symlink at
  if [[ ! -f $SRC ]]; then
    err "ERROR: source file $SRC does not exist; cannot link to $DST."
    exit 1
  fi
  _link_path "file" "$SRC" "$DST"
}

link_directory() {
  local SRC=$1 # source directory (inside the dotfiles)
  local DST=$2 # destination to create the symlink at
  if [[ ! -d $SRC ]]; then
    err "ERROR: source directory $SRC does not exist; cannot link to $DST."
    exit 1
  fi
  _link_path "directory" "$SRC" "$DST"
}

link_to_home() {
  local RC_NAME=$1          # Name
  local PATH_IN_DOTFILES=$2 # File name in .dotfiles
  local PATH_IN_HOME=$3     # Target in $HOME
  local SRC_PATH="$THISDIR/$PATH_IN_DOTFILES"
  local DST_PATH="$HOMEDIR/$PATH_IN_HOME"
  if [[ -f $SRC_PATH ]]; then
    echo "Linking $RC_NAME."
    link_file "$SRC_PATH" "$DST_PATH"
  else
    dim "Skipping: $SRC_PATH does not exist"
  fi
}

link_bin() {
  local BIN_NAME=$1         # Name
  local PATH_IN_DOTFILES=$2 # File name in .dotfiles
  local TARGET_NAME=$3      # Target in $LOCALDIR/bin
  echo "Copying $BIN_NAME. Copy $PATH_IN_DOTFILES to $LOCALDIR/bin/$TARGET_NAME"
  rm -f $LOCALDIR/bin/$TARGET_NAME
  cp -f $THISDIR/$PATH_IN_DOTFILES $LOCALDIR/bin/$TARGET_NAME

}

# Ensure expected directories exist
ensure_local_exists() {
  # Dotfiles and program trees
  mkdir -p $LOCALDIR/
  mkdir -p $LOCALDIR/bin
  mkdir -p $LOCALDIR/man
  mkdir -p $LOCALDIR/share
  mkdir -p $NCDIR

  if [[ "$BUILD_ONLY" -eq 1 ]]; then
    return 0
  fi

  # Editors / tools configured by the installer (see dependencies/*.sh configure_* fns)
  (umask 077 mkdir -p $HOMEDIR/.config)
  (umask 077 mkdir -p $HOMEDIR/.vimfiles)

  # Just for being safe
  (umask 077 mkdir -p $HOMEDIR/.ssh)

  # Histfile backups -- to misquote a great man: "I cannot live without [histfiles]!"
  (umask 077 && mkdir -p "$HISTFILE_BACKUP_DIR")
}
