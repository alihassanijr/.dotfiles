#!/usr/bin/env bash
# gnu coreutils

COREUTILS_VERSION="9.5"

install_coreutils() {
  echo "Installing dependency: coreutils"
  
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/coreutils/coreutils-$COREUTILS_VERSION.tar.xz"
    "https://ftp.gnu.org/gnu/coreutils/coreutils-$COREUTILS_VERSION.tar.xz"
  )
  local PACKAGETARNAME="coreutils-$COREUTILS_VERSION.tar.xz"
  local PACKAGEDIRNAME="coreutils-$COREUTILS_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir coreutils) || return 1
  
  if [[ -d "$LOCALDIR/lib/perl5/" ]]; then
    export PERL5LIB=$LOCALDIR/lib/perl5/
  fi
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./configure \
      --prefix=${LOCALDIR}/extras/coreutils && \
    make -j$NUM_WORKERS && \
    make install

  if [ $? -ne 0 ]; then
    echo "coreutils build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
