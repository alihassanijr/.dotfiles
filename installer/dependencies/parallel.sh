#!/usr/bin/env bash
# gnu parallel

PARALLEL_VERSION="20260522"

install_parallel() {
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/parallel/parallel-$PARALLEL_VERSION.tar.bz2"
    "https://ftp.gnu.org/gnu/parallel/parallel-$PARALLEL_VERSION.tar.bz2"
  )
  local PACKAGETARNAME="parallel-$PARALLEL_VERSION.tar.bz2"
  local PACKAGEDIRNAME="parallel-$PARALLEL_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir parallel) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./configure \
      --prefix=${LOCALDIR} && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "parallel build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi
  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
