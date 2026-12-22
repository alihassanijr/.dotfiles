#!/usr/bin/env bash
# uv

UV_VERSION="0.11.23"

install_uv() {
  local PACKAGEURLS=(
      "https://releases.astral.sh/github/uv/releases/download/$UV_VERSION/uv-installer.sh"
  )
  local PACKAGE_INSTALLER_FN="uv-installer.sh"
  
  cd $THISDIR
  local TMP_BUILD_DIR
  TMP_BUILD_DIR=$(build_tmpdir uv) || return 1

  cd $TMP_BUILD_DIR && \
      fetch_package $PACKAGE_INSTALLER_FN "${PACKAGEURLS[@]}" && \
      XDG_BIN_HOME=$LOCALDIR/bin \
      INSTALLER_NO_MODIFY_PATH=1 \
      UV_NO_MODIFY_PATH=1 \
      bash $PACKAGE_INSTALLER_FN \
        --verbose

  if [ $? -ne 0 ]; then
      echo "uv build failed."
      cd $THISDIR
      rm -rf $TMP_BUILD_DIR
      return 1
  fi

  cd $THISDIR
  rm -rf $TMP_BUILD_DIR
}

preconfigure_uv() {
  if [ ! -d $PYTHON_BASE_VENV_DIR ]; then
    echo "Setting up base python environment at $PYTHON_BASE_VENV_DIR"
    # --seed: also install pip into the venv; uv skips it by default in favor of `uv pip`.
    uv venv $PYTHON_BASE_VENV_DIR --python 3.12 --seed
  else
    echo "Base python environment already set up at $PYTHON_BASE_VENV_DIR, skipping..."
  fi
}
