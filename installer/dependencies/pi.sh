#!/usr/bin/env bash
# Pi coding agent
# Prebuilt standalone release from earendil-works/pi (no Node needed). The archive unpacks to a
# `pi/` directory: the executable plus the files it loads from its own directory (themes, assets,
# wasm, native helpers). Keep the release in $LOCALDIR/extras/pi and symlink the binary into bin/.

PI_VERSION="1.11.0"

install_pi() (
    set +e

    # Dependency: node (pi installs pinned packages in settings.json via npm)
    source installer/dependencies/node.sh
    check_and_install_dependency "node" "$LOCALDIR/bin/node" "install_node" || {
        echo "pi dependency resolution failed. Won't attempt install."
        return 1
    }

    local platform=""
    local sha256=""

    # Hashes: https://github.com/earendil-works/pi/releases/tag/v$PI_VERSION
    if [[ "$_OS_NAME" == "darwin" ]] && [[ "$_ARCH" == "arm64" || "$_ARCH" == "aarch64" ]]; then
        platform="darwin-arm64"
        sha256="44628583b354ea6ed3652befc8fbedffdea637086cd845d2e10e8347f2436621"
    elif [[ "$_OS_NAME" == "darwin" ]] && [[ "$_ARCH" == "x86_64" ]]; then
        platform="darwin-x64"
        sha256="7a3dd4a2cc6ff92cca33553004b7137ed085c014eb6df0e902f9d0fe046f72ef"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$_ARCH" == "aarch64" || "$_ARCH" == "arm64" ]]; then
        platform="linux-arm64"
        sha256="d13dfb0ea87bbac2b740b7a290e44aeded314aef8376a709cb01254528186ca9"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$_ARCH" == "x86_64" ]]; then
        platform="linux-x64"
        sha256="347e2f9f2a33eca08b60587e227ea9262772bf1f344708a9b7fc31f7d2bcb6ba"
    fi

    if [[ "$platform" == "" ]]; then
        echo "Failed to install pi: unsupported platform $_OS_NAME/$_ARCH."
        return 1
    fi

    local PACKAGETARNAME="pi-$platform.tar.gz"
    local PACKAGEURL="https://github.com/earendil-works/pi/releases/download/v$PI_VERSION/$PACKAGETARNAME"
    local PIDIR="${LOCALDIR%/}/extras/pi"

    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir pi) || return 1

    cd $TMP_BUILD_DIR && \
        fetch_package $PACKAGETARNAME $PACKAGEURL && \
        verify_sha256 $PACKAGETARNAME $sha256 && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        mkdir -p "${LOCALDIR%/}/extras" "${LOCALDIR%/}/bin" && \
        rm -rf "$PIDIR" && \
        mv pi "$PIDIR" && \
        chmod +x "$PIDIR/pi" && \
        (cd "${LOCALDIR%/}/bin" && link_file "../extras/pi/pi" "$PWD/pi")

    if [ $? -ne 0 ]; then
        echo "pi install failed."
        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
)

configure_pi() {
    # Pi keeps config and state in ~/.pi/agent. Skills, extensions and memory layers are one
    # directory each, so another dotfiles repo links its own next to these without touching
    # this one (agentfiles/pi/README.md).
    local src="$THISDIR/agentfiles/pi"
    local agent="$HOMEDIR/.pi/agent"
    mkdir -p "$agent/themes" "$agent/extensions/pi-permission-system" "$agent/skills"
    link_to_home "Pi config" "agentfiles/pi/settings.json" ".pi/agent/settings.json"

    update_json "$src/models.json" "$agent/models.json" providers || exit 1
    update_json "$src/mcp.json" "$agent/mcp.json" mcpServers || exit 1

    link_to_home "Pi keybindings" "agentfiles/pi/keybindings.json" ".pi/agent/keybindings.json"
    link_to_home "Pi prompt" "agentfiles/pi/AGENTS.md" ".pi/agent/AGENTS.md"
    # Themes, one file each.
    link_to_home "Pi theme (monty)" "agentfiles/pi/themes/monty.json" ".pi/agent/themes/monty.json"

    # Extensions, one directory per feature, linked for automatic discovery.
    local extension
    for extension in paranoia-blues montifier montifier-footer montifier-panel \
                     montifier-permission-focus montifier-model-discovery \
                     montifier-prompt-management montifier-scratch-space \
                     montifier-session-manager montifier-gpt-therapy three-level-memory; do
        link_directory "$src/extensions/$extension" "$agent/extensions/$extension"
    done
    # Rulebook of the permission engine (the package pinned in settings.json reads it here).
    link_to_home "Pi permission rules" "agentfiles/pi/permissions/config.json" \
        ".pi/agent/extensions/pi-permission-system/config.json"
    # Pi's own skills, one directory per skill.
    link_directory "$src/skills/tmnt" "$agent/skills/tmnt"
    link_directory "$src/skills/astra-comical" "$agent/skills/astra-comical"
    link_directory "$src/skills/move-to-dotfiles" "$agent/skills/move-to-dotfiles"

    # Each repository supplies one GLOBAL layer. Never replace an existing memory tree.
    mkdir -p "$agent/memory"
    local layer="$agent/memory/dotfiles"
    if [[ ! -e "$layer" && ! -L "$layer" ]]; then
        link_directory "$src/memory" "$layer"
    elif [[ ! -L "$layer" || ! "$layer" -ef "$src/memory" ]]; then
        warn "Keeping existing $layer. Reconcile it with $src/memory before linking."
    fi

    # Add links for named projects tracked in this repo here, one directory per project:
    # $agent/memory-projects/<name> -> $src/memory-projects/<name>
    # Never link the parent directory or replace an existing project.
}
