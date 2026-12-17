#!/usr/bin/env bash
# Ripgrep (rg) installer
# RIP, grep!

RG_VERSION="14.1.1"

install_rg() {
    local RGURL=""
    local arch="$(uname -m)"

    cd $THISDIR

    if [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "arm64" ]]; then
        RGURL="https://github.com/BurntSushi/ripgrep/releases/download/$RG_VERSION/ripgrep-$RG_VERSION-aarch64-apple-darwin.tar.gz"
    elif [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "x86_64" ]]; then
        RGURL="https://github.com/BurntSushi/ripgrep/releases/download/$RG_VERSION/ripgrep-$RG_VERSION-x86_64-apple-darwin.tar.gz"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "x86_64" ]]; then
        RGURL="https://github.com/BurntSushi/ripgrep/releases/download/$RG_VERSION/ripgrep-$RG_VERSION-x86_64-unknown-linux-musl.tar.gz"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "arm" ]]; then
        RGURL="https://github.com/BurntSushi/ripgrep/releases/download/$RG_VERSION/ripgrep-$RG_VERSION-arm-unknown-linux-gnueabihf.tar.gz"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ ( "$arch" == "arm64" || "$arch" == "aarch64" ) ]]; then
        RGURL="https://github.com/BurntSushi/ripgrep/releases/download/$RG_VERSION/ripgrep-$RG_VERSION-aarch64-unknown-linux-gnu.tar.gz"
    fi
    if [[ "$RGURL" != "" ]]; then
        local TMP_BUILD_DIR
        TMP_BUILD_DIR=$(build_tmpdir rg) || return 1
        echo "Fetching static ripgrep"
        cd $TMP_BUILD_DIR && fetch_package "$(basename $RGURL)" $RGURL && tar -xzf ripgrep*.tar.gz && rm ripgrep*.tar.gz && mv ripgrep*/rg $LOCALDIR/bin/rg
        if [ $? -ne 0 ]; then
            echo "Failed to fetch/install ripgrep."
            cd $THISDIR
            rm -rf $TMP_BUILD_DIR
            return 1
        fi
    else
        echo "Failed to install static ripgrep. Please install it manually before proceeding."
        echo "arch: $arch"
        echo "os: $_OS_NAME"
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
