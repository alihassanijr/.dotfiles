#!/usr/bin/env bash
# Htop builder
# Sometimes not pre-installed, and I insist on having everything regardless
# of my sudo access. And let's face it, that's not always the only limit.

HTOP_VERSION="3.5.1"

install_htop() {
    if [[ -f "$NCDIR/bin/ncursesw6-config" ]]; then
        local PACKAGEURL="https://github.com/htop-dev/htop/archive/refs/tags/$HTOP_VERSION.tar.gz"
        local PACKAGETARNAME="htop-$HTOP_VERSION.tar.gz"
        local PACKAGEDIRNAME="htop-$HTOP_VERSION"

        cd $THISDIR
        local TMP_BUILD_DIR
        TMP_BUILD_DIR=$(build_tmpdir htop) || return 1

        cd $TMP_BUILD_DIR && \
            fetch_package $PACKAGETARNAME $PACKAGEURL && \
            tar -xzf $PACKAGETARNAME && \
            rm $PACKAGETARNAME && \
            cd $PACKAGEDIRNAME && \
            ./autogen.sh && \
            HTOP_NCURSES6_CONFIG_SCRIPT=$NCDIR/bin/ncursesw6-config \
            LDFLAGS="-L$NCDIR/lib" \
            CPPFLAGS="-I$NCDIR/include" \
            CFLAGS="-I$NCDIR/include" \
            ./configure --prefix=$LOCALDIR && \
            make -j$NUM_WORKERS VERBOSE=1 && \
            make install

        if [ $? -ne 0 ]; then
            echo "htop build failed."
            cd $THISDIR
            rm -rf $TMP_BUILD_DIR
            return 1
        fi

        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
    else
        echo "ncurses not found! htop requires ncurses!"
        return 1
    fi
}

configure_htop() {
    # Htop config
    link_directory "$THISDIR/config/htop" "$HOMEDIR/.config/htop"
}
