#!/usr/bin/env bash
# M4

M4_VERSION="1.4.19"

install_m4() {
    echo "Installing m4"

    local PACKAGEURLS=(
        "https://ftpmirror.gnu.org/gnu/m4/m4-$M4_VERSION.tar.xz"
        "https://ftp.gnu.org/gnu/m4/m4-$M4_VERSION.tar.xz"
    )
    local PACKAGETARNAME="m4-$M4_VERSION.tar.xz"
    local PACKAGEDIRNAME="m4-$M4_VERSION"
    
    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir m4) || return 1

    # Bundled gnulib fails to compile under the default C standard of newer compilers.
    if require_gcc17_pin; then
        local -x CFLAGS="-std=gnu17 $CFLAGS"
    fi

    cd $TMP_BUILD_DIR && \
        fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
        tar -xf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        cd $PACKAGEDIRNAME && \
        ./configure \
          --prefix=${LOCALDIR} \
          --disable-dependency-tracking && \
        make -j$NUM_WORKERS && \
        make install

    if [ $? -ne 0 ]; then
        echo "m4 build failed."
        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
