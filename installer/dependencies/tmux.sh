#!/usr/bin/env bash
# Tmux

LIBEVENT_VERSION="2.1.12"
UTF8PROC_VERSION="2.9.0"

#TMUX_VERSION="3.7"
#TMUX_URL="https://github.com/tmux/tmux/releases/download/$TMUX_VERSION/tmux-$TMUX_VERSION.tar.gz"
#TMUX_FROM_SOURCE=0

# tmux 3.7 + ali's patch 1
# https://github.com/alihassanijr/tmux/releases/tag/3.7-ap1
TMUX_VERSION="3.7-ap1"
TMUX_URL="https://github.com/alihassanijr/tmux/archive/refs/tags/$TMUX_VERSION.tar.gz"
TMUX_FROM_SOURCE=1

install_libevent() {

  # Dependency: libtool
  source installer/dependencies/libtool.sh
  check_and_install_dependency "libtool" "$LOCALDIR/bin/libtool" "install_libtool" || {
    echo "Libevent dependency resolution failed. Won't attempt build.";
    return 1
  }

  echo "Installing dependency: libevent"
  
  local PACKAGEURL="https://github.com/libevent/libevent/archive/refs/tags/release-$LIBEVENT_VERSION-stable.tar.gz"
  local PACKAGETARNAME="libevent-release-$LIBEVENT_VERSION-stable.tar.gz"
  local PACKAGEDIRNAME="libevent-release-$LIBEVENT_VERSION-stable"

  if [[ "$_OS_NAME" == "darwin" ]]; then
    ADDITIONAL_LIBEVENT_CONF_ARGS="--disable-openssl"
  fi
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir libevent) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME $PACKAGEURL && \
    tar -xzf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    ./autogen.sh && \
    ./configure \
      --prefix=${LOCALDIR} \
      $ADDITIONAL_LIBEVENT_CONF_ARGS \
      --disable-dependency-tracking \
      --disable-debug-mode && \
    make -j$NUM_WORKERS && \
    make install

  if [ $? -ne 0 ]; then
    echo "Libevent build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi
  
  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}

install_utf8proc() {
  echo "Installing dependency: utf8proc"
  
  local PACKAGEURL="https://github.com/JuliaStrings/utf8proc/archive/refs/tags/v$UTF8PROC_VERSION.tar.gz"
  local PACKAGETARNAME="utf8proc.tar.gz"
  local PACKAGEDIRNAME="utf8proc-$UTF8PROC_VERSION/"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir utf8proc) || return 1
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME $PACKAGEURL && \
    tar -xzf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    make -j$NUM_WORKERS install prefix=${LOCALDIR}

  if [ $? -ne 0 ]; then
    echo "Utf8proc build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}

install_tmux_dependencies() {
  # Dependency: bison
  source installer/dependencies/bison.sh
  check_and_install_dependency "bison" "$LOCALDIR/bin/bison" "install_bison" || {
    echo "FAILED TO BUILD TMUX DEPENDENCY: bison!"; return 1
  }

  # Dependency: libevent
  if [[ -f "$LOCALDIR/include/event.h" ]]; then
    echo "Libevent is already installed, skipping..."
  else
    install_libevent || { echo "FAILED TO BUILD TMUX DEPENDENCY: libevent!"; return 1; }
  fi

  # Dependency: utf8proc
  if [[ -f "$LOCALDIR/include/utf8proc.h" ]]; then
    echo "utf8proc is already installed, skipping..."
  else
    install_utf8proc || { echo "FAILED TO BUILD TMUX DEPENDENCY: ut8proc!"; return 1; }
  fi
}

build_tmux() {
  local PACKAGEURL=$TMUX_URL
  local PACKAGETARNAME="tmux-$TMUX_VERSION.tar.gz"
  local PACKAGEDIRNAME="tmux-$TMUX_VERSION/"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir tmux) || return 1

  if [[ "$_OS_NAME" == "darwin" ]]; then
    ADDITIONAL_TMUX_CONF_ARGS="-with-TERM=screen-256color"
    export CFLAGS="-Wno-error=int-conversion -Wno-error=implicit-function-declaration ${CFLAGS:-}"
  fi
  
  cd $TMP_BUILD_DIR && \
    fetch_package $PACKAGETARNAME $PACKAGEURL && \
    tar -xzf $PACKAGETARNAME && \
    rm $PACKAGETARNAME && \
    cd $PACKAGEDIRNAME && \
    { [[ "$TMUX_FROM_SOURCE" != "1" ]] || ./autogen.sh; } && \
    ./configure \
      --enable-sixel \
      --enable-utf8proc \
      $ADDITIONAL_TMUX_CONF_ARGS \
      --prefix=${LOCALDIR} && \
    make -j$NUM_WORKERS install

  if [ $? -ne 0 ]; then
    echo "Tmux build failed."
    cd $THISDIR
    rm -rf $TMP_BUILD_DIR
    return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}

install_tmux() {
  if [[ -f "$NCDIR/bin/ncursesw6-config" ]]; then
    install_tmux_dependencies || { echo "FAILED TO BUILD TMUX DEPENDENCIES!"; return 1; }
    build_tmux || { echo "FAILED TO BUILD TMUX!"; return 1; }
  else
    echo "ncurses not found! Tmux requires ncurses!"
    return 1
  fi
}

configure_tmux() {
  # Tmux config files
  if program_exists tmux; then
    if [[ $IS_PERSONAL -eq 1 ]]; then
      echo "Linking PERSONAL tmux config"
      link_file "$THISDIR/rcfiles/tmux/tmux.personal.conf" "$HOMEDIR/.tmux.conf"
    else
      echo "Linking default (remote) tmux config"
      link_file "$THISDIR/rcfiles/tmux/tmux.conf" "$HOMEDIR/.tmux.conf"
    fi

    mkdir -p $HOMEDIR/.config/
    link_directory "$THISDIR/config/tmux" "$HOMEDIR/.config/tmux"
  fi
}
