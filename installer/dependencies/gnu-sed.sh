#!/usr/bin/env bash
# gnu sed

SED_VERSION="4.9"

install_gnu_sed() {
  echo "Installing dependency: gnu sed"
  
  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/sed/sed-$SED_VERSION.tar.xz"
    "https://ftp.gnu.org/gnu/sed/sed-$SED_VERSION.tar.xz"
  )
  local PACKAGETARNAME="sed-$SED_VERSION.tar.xz"
  local PACKAGEDIRNAME="sed-$SED_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir gnu_sed) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
    tar -xf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./configure \
      --prefix=${LOCALDIR} \
      --disable-dependency-tracking && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "gnu sed build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
