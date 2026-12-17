#!/usr/bin/env bash

PROCPS_VERSION="4.0.4"

install_watch() {
  echo "Installing procps/watch"

  local PACKAGEURLS=(
    "https://downloads.sourceforge.net/project/procps-ng/Production/procps-ng-$PROCPS_VERSION.tar.xz"
    "https://newcontinuum.dl.sourceforge.net/project/procps-ng/Production/procps-ng-$PROCPS_VERSION.tar.xz"
  )
  local PACKAGETARNAME="procps-ng-$PROCPS_VERSION.tar.xz"
  local PACKAGEDIRNAME="procps-ng-$PROCPS_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir watch) || return 1

  cd $TMP_BUILD_DIR && \
      fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
      tar -xf $PACKAGETARNAME && \
      rm $PACKAGETARNAME && \
      cd $PACKAGEDIRNAME && \
      ./configure \
        --prefix=$TMP_BUILD_DIR/build/ \
        --disable-dependency-tracking \
        --disable-nls \
        --enable-watch8bit \
        --with-ncurses \
        --verbose \
        CFLAGS="-I$NCDIR/include/" \
        CPPFLAGS="-I$NCDIR/include/" && \
      make -j$NUM_WORKERS src/watch &&
      mv src/watch ${LOCALDIR}/bin/ && \
      mkdir -p ${LOCALDIR}/man/man1/ && \
      mv man/watch.1 ${LOCALDIR}/man/man1/

  if [ $? -ne 0 ]; then
    echo "procps/watch build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
