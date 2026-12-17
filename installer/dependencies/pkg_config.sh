#!/usr/bin/env bash
# pkg-config

PKG_CONFIG_VERSION="0.29.2"

install_pkg_config() {
    echo "Installing pkg-config"

    local PACKAGEURL="https://pkgconfig.freedesktop.org/releases/pkg-config-$PKG_CONFIG_VERSION.tar.gz"
    local PACKAGETARNAME="pkg-config-$PKG_CONFIG_VERSION.tar.gz"
    local PACKAGEDIRNAME="pkg-config-$PKG_CONFIG_VERSION"
    
    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir pkg-config) || return 1

    cd $TMP_BUILD_DIR && \
        curl -o $PACKAGETARNAME $PACKAGEURL && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME

    if [[ "$_OS_NAME" == "darwin" ]]; then
        cd $TMP_BUILD_DIR && \
            cd $PACKAGEDIRNAME && \
            CFLAGS="-Wno-int-conversion" ./configure \
              --with-internal-glib \
              --disable-host-tool  \
              --disable-debug \
              --prefix=${LOCALDIR} && \
            CFLAGS="-Wno-int-conversion" make -j$NUM_WORKERS && \
            CFLAGS="-Wno-int-conversion" make install
    else
        # TODO: this is untested; I've only needed to install
        # pkg-config on mac.

        # Bundled glib fails to compile under the default C standard of newer compilers.
        if require_gcc17_pin; then
            local -x CFLAGS="-std=gnu17 $CFLAGS"
        fi

        cd $TMP_BUILD_DIR && \
            cd $PACKAGEDIRNAME && \
            ./configure \
              --with-internal-glib \
              --disable-host-tool  \
              --disable-debug \
              --prefix=${LOCALDIR} && \
            make -j$NUM_WORKERS && \
            make install
    fi

    if [ $? -ne 0 ]; then
        echo "pkg-config build failed."
        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
        return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
