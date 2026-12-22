#!/usr/bin/env bash
# CMake installer
# Fetches the expected build and dumps it
# I am tired of the old cmakes and having to use conda whenever I need cutlass.

CMAKE_VERSION="4.1.0"

install_cmake() {
    local CMAKEURL=""
    local CMAKEDIR="cmake*/"
    local arch="$(uname -m)"
    
    cd $THISDIR

    if [[ "$_OS_NAME" == "darwin" ]]; then
        CMAKEURL="https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-macos-universal.tar.gz"
        CMAKEDIR="cmake*/CMake.app/Contents/"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "x86_64" ]]; then
        CMAKEURL="https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-linux-x86_64.tar.gz"
    elif [[ "$_OS_NAME" == "linux" ]] && [[ "$arch" == "aarch64" ]]; then
        CMAKEURL="https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-linux-aarch64.tar.gz"
    fi
    if [[ "$CMAKEURL" != "" ]]; then
        local TMP_BUILD_DIR
        TMP_BUILD_DIR=$(build_tmpdir cmake) || return 1
        echo "Fetching static cmake binaries"
        cd $TMP_BUILD_DIR && fetch_package "$(basename $CMAKEURL)" $CMAKEURL && tar -xzf cmake*.tar.gz && rm cmake*.tar.gz && \
            mv $CMAKEDIR/bin/* $LOCALDIR/bin/ && \
            cp -r -n -v $CMAKEDIR/share/* $LOCALDIR/share/
        if [ $? -ne 0 ]; then
            echo "Failed to fetch/install cmake."
            cd $THISDIR
            rm -rf $TMP_BUILD_DIR
            return 1
        fi
    else
        echo "Failed to install static cmake. Please install it manually before proceeding."
        echo "arch: $arch"
        echo "os: $_OS_NAME"
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
