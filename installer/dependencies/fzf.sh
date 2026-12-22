#!/usr/bin/env bash
# Fzf builder
# Fuzzy finder

FZF_VERSION="0.73.1"

install_fzf() {
    local PACKAGEURL="https://github.com/junegunn/fzf/archive/refs/tags/v$FZF_VERSION.tar.gz"
    local PACKAGETARNAME="fzf-$FZF_VERSION.tar.gz"
    local PACKAGEDIRNAME="fzf-$FZF_VERSION"

    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir fzf) || return 1

    cd $TMP_BUILD_DIR && \
        fetch_package $PACKAGETARNAME $PACKAGEURL && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        mv $PACKAGEDIRNAME $FZF_DIR/.fzf && \
        cd $FZF_DIR/.fzf && \
        HOME=$FZF_DIR XDG_CONFIG_HOME=$FZF_DIR \
          ./install \
            --key-bindings \
            --completion \
            --no-update-rc

    if [ $? -ne 0 ]; then
        echo "fzf build failed."
        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
