#!/usr/bin/env bash
# Pi coding agent
# Prebuilt standalone release from earendil-works/pi (no Node needed). The archive unpacks to a
# `pi/` directory: the executable plus the files it loads from its own directory (themes, assets,
# wasm, native helpers). The whole directory goes to $LOCALDIR/extras/pi, and $LOCALDIR/bin/pi is
# a launcher that execs the real binary, so pi still finds those files next to itself.

PI_VERSION="1.10.0"

install_pi() {
    local TMPDIR=$(build_tmpdir pi)
    local arch="$(uname -m)"
    local platform=""

    if [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "arm64" || "$arch" == "aarch64" ]]; then
        platform="darwin-arm64"
    elif [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "x86_64" ]]; then
        platform="darwin-x64"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "aarch64" || "$arch" == "arm64" ]]; then
        platform="linux-arm64"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "x86_64" ]]; then
        platform="linux-x64"
    fi

    if [[ "$platform" == "" ]]; then
        echo "Failed to install pi: unsupported platform $_OS_NAME/$arch."
        return 1
    fi

    local PACKAGETARNAME="pi-$platform.tar.gz"
    local PACKAGEURL="https://github.com/earendil-works/pi/releases/download/v$PI_VERSION/$PACKAGETARNAME"
    # $LOCALDIR ends in a slash; strip it so the launcher holds a clean path.
    local PIDIR="${LOCALDIR%/}/extras/pi"
    local LAUNCHER="${LOCALDIR%/}/bin/pi"

    cd $THISDIR
    rm -rf $TMPDIR
    mkdir -p $TMPDIR

    cd $TMPDIR && \
        fetch_package $PACKAGETARNAME $PACKAGEURL && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        mkdir -p "${LOCALDIR%/}/extras" "${LOCALDIR%/}/bin" && \
        rm -rf "$PIDIR" && \
        mv pi "$PIDIR" && \
        chmod +x "$PIDIR/pi" && \
        printf '#!/bin/sh\nexec "%s/pi" "$@"\n' "$PIDIR" > "$LAUNCHER" && \
        chmod +x "$LAUNCHER"

    if [ $? -ne 0 ]; then
        echo "pi install failed."
        cd $THISDIR
        rm -rf $TMPDIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMPDIR
}

configure_pi() {
    # Pi keeps config and state in ~/.pi/agent. Skills, extensions and memory layers are one
    # directory each, so another dotfiles repo links its own next to these without touching
    # this one (agentfiles/pi/README.md).
    local src="$THISDIR/agentfiles/pi"
    local agent="$HOMEDIR/.pi/agent"
    mkdir -p "$agent/themes" "$agent/extensions/pi-permission-system" "$agent/skills"
    link_to_home "Pi config" "agentfiles/pi/settings.json" ".pi/agent/settings.json"
    link_to_home "Pi model overrides" "agentfiles/pi/models.json" ".pi/agent/models.json"
    link_to_home "Pi keybindings" "agentfiles/pi/keybindings.json" ".pi/agent/keybindings.json"
    link_to_home "Pi prompt" "agentfiles/pi/AGENTS.md" ".pi/agent/AGENTS.md"
    # Themes, one file each.
    link_to_home "Pi theme (monty)" "agentfiles/pi/themes/monty.json" ".pi/agent/themes/monty.json"

    # Extensions, one directory per feature, linked for automatic discovery.
    local extension
    for extension in paranoia-blues permission-focus memory footer montifier prefix-history; do
        link_directory "$src/extensions/$extension" "$agent/extensions/$extension"
    done
    # Rulebook of the permission engine (the package pinned in settings.json reads it here).
    link_to_home "Pi permission rules" "agentfiles/pi/permissions/config.json" \
        ".pi/agent/extensions/pi-permission-system/config.json"
    # Pi's own skills, one directory per skill.
    link_directory "$src/skills/tmnt" "$agent/skills/tmnt"

    # Each repository supplies one GLOBAL layer. Never replace an existing memory tree.
    mkdir -p "$agent/memory"
    local layer="$agent/memory/dotfiles"
    if [[ ! -e "$layer" && ! -L "$layer" ]]; then
        link_directory "$src/memory" "$layer"
    elif [[ ! -L "$layer" || ! "$layer" -ef "$src/memory" ]]; then
        warn "Keeping existing $layer. Reconcile it with $src/memory before linking."
    fi

    # Link one named project, never the parent or an existing local memory tree.
    local projects="$agent/memory-projects"
    local project="$projects/dotfiles"
    if [[ -L "$projects" ]]; then
        warn "Skipping project memory: $projects must be a real directory."
    elif [[ ! -e "$project" && ! -L "$project" ]]; then
        mkdir -p "$projects"
        link_directory "$src/memory-projects/dotfiles" "$project"
    elif [[ ! -L "$project" || ! "$project" -ef "$src/memory-projects/dotfiles" ]]; then
        warn "Keeping existing $project. Reconcile it with $src/memory-projects/dotfiles before linking."
    fi
}
