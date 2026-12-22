#!/usr/bin/env bash
# Autoconf

AUTOCONF_VERSION="2.72"

install_autoconf() {
    check_hard_dependency "m4"

    local PACKAGEURLS=(
        "https://ftpmirror.gnu.org/gnu/autoconf/autoconf-$AUTOCONF_VERSION.tar.gz"
        "https://ftp.gnu.org/gnu/autoconf/autoconf-$AUTOCONF_VERSION.tar.gz"
    )
    local PACKAGETARNAME="autoconf-$AUTOCONF_VERSION.tar.gz"
    local PACKAGEDIRNAME="autoconf-$AUTOCONF_VERSION"
    
    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir autoconf) || return 1

    cd $TMP_BUILD_DIR && \
        fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
        tar -xzf $PACKAGETARNAME && \
        rm $PACKAGETARNAME && \
        cd $PACKAGEDIRNAME && \
        ./configure \
          --prefix=${LOCALDIR} && \
        make -j$NUM_WORKERS install

    if [ $? -ne 0 ]; then
      echo "autoconf build failed."
      cd $THISDIR
      rm -rf $TMP_BUILD_DIR
      return 1
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
