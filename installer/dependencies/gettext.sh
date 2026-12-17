#!/usr/bin/env bash

GETTEXT_VERSION="0.22.5"

install_gettext() {
  echo "Installing gettext"

  local PACKAGEURLS=(
    "https://ftpmirror.gnu.org/gnu/gettext/gettext-$GETTEXT_VERSION.tar.gz"
    "https://ftp.gnu.org/gnu/gettext/gettext-$GETTEXT_VERSION.tar.gz"
  )
  local PACKAGETARNAME="gettext-$GETTEXT_VERSION.tar.gz"
  local PACKAGEDIRNAME="gettext-$GETTEXT_VERSION"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir gettext) || return 1

  cd $TMP_BUILD_DIR && \
      fetch_package $PACKAGETARNAME "${PACKAGEURLS[@]}" && \
      tar -xzf $PACKAGETARNAME && \
      rm $PACKAGETARNAME && \
      cd $PACKAGEDIRNAME && \
      ./configure \
        --prefix=${LOCALDIR} \
        --disable-silent-rules \
        --with-included-glib \
        --with-included-libcroco \
        --with-included-libunistring \
        --with-included-libxml \
        --with-included-gettext \
        --disable-java \
        --disable-csharp \
        --without-git \
        --without-cvs \
        --without-xz && \
      make -j$NUM_WORKERS && \
      make install

  if [ $? -ne 0 ]; then
    echo "gettext build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}
