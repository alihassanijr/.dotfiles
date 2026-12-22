#!/usr/bin/env bash
# libtool: shared dependency between tmux and aria2

LIBTOOL_VERSION="2.4.7"

install_libtool() {
  echo "Installing dependency: libtool"
  
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/libtool/libtool-$LIBTOOL_VERSION.tar.xz"
    "https://ftp.gnu.org/gnu/libtool/libtool-$LIBTOOL_VERSION.tar.xz"
  )
  local PACKAGETARNAME="libtool-$LIBTOOL_VERSION.tar.xz"
  local PACKAGEDIRNAME="libtool-$LIBTOOL_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir libtool) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./configure \
      --prefix=${LOCALDIR} \
      --disable-dependency-tracking \
      --enable-ltdl-install && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "Libtool build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi
  
  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
