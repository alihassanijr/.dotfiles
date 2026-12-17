#!/usr/bin/env bash
# NCurses builder
# Vim, Vifm, and htop require curses or ncurses

NCURSES_VERSION="6.4"

install_ncurses() {
    local NCURSESURLS=(
        "https://invisible-mirror.net/archives/ncurses/ncurses-$NCURSES_VERSION.tar.gz"
        "https://ftp.gnu.org/pub/gnu/ncurses/ncurses-$NCURSES_VERSION.tar.gz"
    )
    
    cd $THISDIR
    local TMP_BUILD_DIR
    TMP_BUILD_DIR=$(build_tmpdir ncurses) || return 1

    # ncurses fails to compile under the default C standard of newer compilers. configure
    # below is handed its own CFLAGS, which overrides the environment, so the pin goes there.
    local NCURSES_CFLAGS="-I$NCDIR/include"
    if require_gcc17_pin; then
        NCURSES_CFLAGS="-std=gnu17 $NCURSES_CFLAGS"
    fi

    cd $TMP_BUILD_DIR && \
        fetch_package "ncurses-$NCURSES_VERSION.tar.gz" "${NCURSESURLS[@]}" && \
        tar -xzf ncurses*.tar.gz && \
        rm ncurses*.tar.gz && \
        cd ncurses-$NCURSES_VERSION && \
        ./configure \
            --enable-widec \
            --with-shared \
            --enable-pc-files \
            --prefix=$NCDIR \
            CFLAGS="$NCURSES_CFLAGS" \
            LIBS="-L$NCDIR/lib" && \
        make -j$NUM_WORKERS VERBOSE=1 && \
        make install

    if [ $? -ne 0 ]; then
        echo "ncurses build failed."
        cd $THISDIR
        rm -rf $TMP_BUILD_DIR
        return 1
    fi

    if [[ "$_OS_NAME" != "darwin" ]]; then
      # libtinfo is provided by ncurses and has the same api.
      # Some linux builds fail if they don't resolve libtinfo.so.5
      # https://bugs.centos.org/view.php?id=11423
      # https://bugs.launchpad.net/ubuntu/+source/ncurses/+bug/259139
      # https://github.com/Homebrew/homebrew-core/blob/de082970c864349afb94745a771698c429d89fbf/Formula/n/ncurses.rb#L71C7-L74C70
      ln -s libncursesw.so $NCDIR/lib/libtinfo.so
      ln -s libtinfo.so $NCDIR/lib/libtinfo.so.5
    fi

    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
}
