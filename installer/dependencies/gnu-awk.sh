#!/usr/bin/env bash
# gnu awk

AWK_VERSION="5.4.0"

install_gnu_awk() {
  echo "Installing dependency: gnu awk"
  
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/gawk/gawk-$AWK_VERSION.tar.xz"
    "https://ftp.gnu.org/gnu/gawk/gawk-$AWK_VERSION.tar.xz"
  )
  local PACKAGETARNAME="gawk-$AWK_VERSION.tar.xz"
  local PACKAGEDIRNAME="gawk-$AWK_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir gnu_awk) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./configure \
      --prefix=${LOCALDIR} \
      --disable-silent-rules \
      --without-libsigsegv-prefix && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "gnu awk build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
