#!/usr/bin/env bash
# bash
# yeah, I make my own bash too... because BSD stands of Big Sack of D... Disappointment
# "oh you want to run your scripts on your mac? why don't you run docker first..." no more!!!

BASH_VERSION="5.3"

build_bash() {
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/bash/bash-$BASH_VERSION.tar.gz"
    "https://ftp.gnu.org/gnu/bash/bash-$BASH_VERSION.tar.gz"
    "https://mirrors.kernel.org/gnu/bash/bash-$BASH_VERSION.tar.gz"
    "https://mirrors.ocf.berkeley.edu/gnu/bash/bash-$BASH_VERSION.tar.gz"
  )
  local PACKAGETARNAME="bash-$BASH_VERSION.tar.gz"
  local PACKAGEDIRNAME="bash-$BASH_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir bash) || return 1
  
  # NOTE: in some os-es, bash builder ignores curses lib paths in LD_LIBRARY_PATH
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xzf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    CFLAGS="-L$NCDIR/lib $CFLAGS" \
    CPPFLAGS="-L$NCDIR/lib $CPPFLAGS" \
    ./configure \
       --with-curses \
       --with-installed-readline \
      --prefix=${LOCALDIR} && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "bash build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi
  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}

install_bash() {
  if [[ -f "$NCDIR/bin/ncursesw6-config" ]]; then
    build_bash
  else
    echo "ncurses not found! bash requires ncurses!"
    return 1
  fi
}
