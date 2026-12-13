#!/usr/bin/env bash
# Claude Code
# The official installer downloads a platform binary then runs `claude install`,
# which only copies that binary into ~/.local/bin. We skip that and drop the
# pinned binary straight into $LOCALDIR/bin ourselves, so it honors PROGRAMS_PATH.

CLAUDE_VERSION="2.1.321"

install_claude() {
    echo "Downloading Claude Code $CLAUDE_VERSION"

    # Detect platform the same way the official installer does.
    local os arch platform
    case "$(uname -s)" in
        Darwin) os="darwin" ;;
        Linux)  os="linux" ;;
        *) echo "Claude Code: unsupported OS $(uname -s)."; return 1 ;;
    esac
    case "$(uname -m)" in
        x86_64|amd64)  arch="x64" ;;
        arm64|aarch64) arch="arm64" ;;
        *) echo "Claude Code: unsupported arch $(uname -m)."; return 1 ;;
    esac
    # Rosetta 2: an x64 shell on an arm64 Mac should grab the native arm64 binary.
    if [ "$os" = "darwin" ] && [ "$arch" = "x64" ] && \
       [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = "1" ]; then
        arch="arm64"
    fi
    # musl libc on Linux gets a different build.
    if [ "$os" = "linux" ] && \
       { [ -f /lib/libc.musl-x86_64.so.1 ] || [ -f /lib/libc.musl-aarch64.so.1 ] || ldd /bin/ls 2>&1 | grep -q musl; }; then
        platform="linux-${arch}-musl"
    else
        platform="${os}-${arch}"
    fi

    local PACKAGEURL="https://downloads.claude.ai/claude-code-releases/$CLAUDE_VERSION/$platform/claude"

    mkdir -p $LOCALDIR/bin
    fetch_package "$LOCALDIR/bin/claude" "$PACKAGEURL" && \
        chmod +x "$LOCALDIR/bin/claude"

    if [ $? -ne 0 ]; then
        echo "Claude Code install failed."
        rm -f "$LOCALDIR/bin/claude"
        return 1
    fi
}

#
# "AGI is here maaaaaaaan! Just let claude do it maaaaan!!!!"
# Result:
# https://github.com/anthropics/claude-code/issues/60755#issuecomment-5311131693
#
# copyOnSelect only lives in ~/.claude.json, which also tracks your local projects!! Brilliant!!!
# So we have to check / patch it... Every single time!
# Oh what a wonderful life!
claude_disable_copy_on_select() {
    local CFG=$HOMEDIR/.claude.json
    if [[ ! -f $CFG ]]; then
        echo "Creating $CFG with copyOnSelect=false"
        echo '{ "copyOnSelect": false }' > "$CFG"
        return 0
    fi
    if grep -q '"copyOnSelect": *false' "$CFG"; then
        dim "copyOnSelect already false in $CFG, skipping..."
        return 0
    fi
    if grep -q '"copyOnSelect": *true' "$CFG"; then
        if [[ "$BUILD_ONLY" -eq 1 ]]; then
            REPLY="y"
        else
            read -p "copyOnSelect is true in $CFG; flip to false? [y/n]: " -r
            echo ""
        fi
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            echo "Leaving copyOnSelect as is."
            return 0
        fi
        sed 's/"copyOnSelect": *true/"copyOnSelect": false/' "$CFG" > "$CFG.tmp" && mv "$CFG.tmp" "$CFG"
        echo "Set copyOnSelect=false in $CFG"
        return 0
    fi
    # key absent: inject after the opening brace (expects pretty-printed JSON, "{" alone on line 1)
    sed '1s/^{$/{ "copyOnSelect": false,/' "$CFG" > "$CFG.tmp" && mv "$CFG.tmp" "$CFG"
    if grep -q '"copyOnSelect": false' "$CFG"; then
        echo "Added copyOnSelect=false to $CFG"
    else
        warn "WARNING: could not add copyOnSelect to $CFG (unexpected format); set it manually."
    fi
}

# Claude's own installer drops a binary in ~/.local/bin and versions in
# ~/.local/share/claude. We install claude under $LOCALDIR ourselves, so
# offer to remove those, and leave a file at ~/.local/share/claude so the
# directory can't be recreated.
claude_clean_home_pollution() {
    local BIN=$HOMEDIR/.local/bin/claude
    local SHARE=$HOMEDIR/.local/share/claude
    local MARKER="# Placeholder by dotfiles installer (installer/configs.sh): blocks claude from recreating this directory."
    if [[ ! -e $BIN && ! -d $SHARE ]]; then
        if [[ -f $SHARE ]] && grep -Fxq "$MARKER" "$SHARE"; then
            dim "$SHARE already blocked by us, skipping..."
        fi
        return 0
    fi

    echo "Cleaning up claude's own install, to prevent home directory pollution due to mindless vibe-coding gone wrong."

    if [[ -e $BIN ]]; then
        read -p "Remove $BIN? [y/n]: " -r
        echo ""
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            rm -f "$BIN"
        fi
    fi

    if [[ -d $SHARE ]]; then
        read -p "Remove $SHARE? [y/n]: " -r
        echo ""
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            rm -rf "$SHARE"
            echo "$MARKER" > "$SHARE"
            make_private_file "$SHARE"
        else
            warn "WARNING: without this, claude will pollute $SHARE with all previous builds."
        fi
    fi
}

configure_claude() {
    mkdir -p "$HOMEDIR/.claude/skills"
    link_to_home "Claude config" "agentfiles/claude/settings.json" ".claude/settings.json"
    link_to_home "Claude keybindings" "agentfiles/claude/keybindings.json" ".claude/keybindings.json"
    link_to_home "Claude prompt" "agentfiles/claude/CLAUDE.md" ".claude/CLAUDE.md"
    link_to_home "Claude memory index" "agentfiles/claude/MEMORY.md" ".claude/MEMORY.md"
    # Memory dir (link_to_home only handles files)
    link_directory "$THISDIR/agentfiles/claude/memory" "$HOMEDIR/.claude/memory"
    # PreToolUse guard hook; settings.json points at ~/.claude/hooks/guard.sh
    link_directory "$THISDIR/agentfiles/claude/hooks" "$HOMEDIR/.claude/hooks"
    # Skills: linked one dir per skill, since ~/.claude/skills also holds
    # skills that don't live in the dotfiles.
    link_directory "$THISDIR/agentfiles/claude/skills/caveman" "$HOMEDIR/.claude/skills/caveman"
    link_directory "$THISDIR/agentfiles/claude/skills/tmnt" "$HOMEDIR/.claude/skills/tmnt"
    claude_disable_copy_on_select
    claude_clean_home_pollution
}
