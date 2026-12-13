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
