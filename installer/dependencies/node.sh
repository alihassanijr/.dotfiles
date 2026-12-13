#!/usr/bin/env bash
# Node.js
# Prebuilt official release from nodejs.org; npm comes inside it. Here for one job: pi installs
# the packages pinned in agentfiles/pi/settings.json through npm. Pi itself is a standalone
# binary and does not run on this node.
# The archive is a tree (bin/, lib/, include/, share/) whose programs find each other by
# relative path, so the whole tree goes to $LOCALDIR/extras/node, and $LOCALDIR/bin gets
# *relative* symlinks to node and npm (same as diff-so-fancy).

NODE_VERSION="24.24.0"

install_node() {
    local TMPDIR=$(build_tmpdir node)
    local arch="$(uname -m)"
    local platform=""
    local sha256=""

    # Hashes: https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt
    if [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "arm64" || "$arch" == "aarch64" ]]; then
        platform="darwin-arm64"
        sha256="a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"
    elif [[ "$_OS_NAME" == "darwin" ]] && [[ "$arch" == "x86_64" ]]; then
        platform="darwin-x64"
        sha256="584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "aarch64" || "$arch" == "arm64" ]]; then
        platform="linux-arm64"
        sha256="b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "x86_64" ]]; then
        platform="linux-x64"
        sha256="dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937"
    fi

    if [[ "$platform" == "" ]]; then
        echo "Failed to install node: unsupported platform $_OS_NAME/$arch."
        return 1
    fi

    local PACKAGEDIRNAME="node-v$NODE_VERSION-$platform"
    local PACKAGETARNAME="$PACKAGEDIRNAME.tar.gz"
    local PACKAGEURL="https://nodejs.org/dist/v$NODE_VERSION/$PACKAGETARNAME"

    cd $THISDIR
    rm -rf $TMPDIR
    mkdir -p $TMPDIR

    # verify_sha256 lives in vim.sh.
    cd $TMPDIR && \
        fetch_package $PACKAGETARNAME $PACKAGEURL && \
        verify_sha256 $PACKAGETARNAME $sha256 && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        mkdir -p $LOCALDIR/extras && \
        rm -rf $LOCALDIR/extras/node && \
        mv $PACKAGEDIRNAME $LOCALDIR/extras/node && \
        rm -f $LOCALDIR/bin/node $LOCALDIR/bin/npm && \
        ln -s ../extras/node/bin/node $LOCALDIR/bin/node && \
        ln -s ../extras/node/bin/npm $LOCALDIR/bin/npm

    if [ $? -ne 0 ]; then
        echo "node install failed."
        cd $THISDIR
        rm -rf $TMPDIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMPDIR
}
