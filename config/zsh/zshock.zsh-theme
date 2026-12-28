# zshock: a cached machine ribbon, a working-context ribbon and a bare input line.
zmodload zsh/datetime
autoload -Uz add-zsh-hook

# Only the two variable references in PROMPT undergo shell substitution. Their values
# are data, not shell code. Quote literal percent signs before Zsh expands prompt escapes.
setopt prompt_subst
unsetopt prompt_bang

typeset -gA _zshockColors=(
  canton  '#174B88'  navy    '#0A3161'  stripe  '#68122D'  red     '#B31942'
  band    '#0C1E34'  slate   '#3B5A81'  muted   '#9DADC0'  amber   '#FFBE5C'
  white   '#FFFFFF'  ink     '#071425'  mint    '#83E6CD'  warning '#fa7970'
  dirty   '#faa356'  unknown '#7b0c04'
)

# Each field is a background, foreground and label. Return the row in the caller's
# REPLY: command substitution would fork and strip the trailing newline.
_zshock_ribbon() {
  local row="%F{${_zshockColors[muted]}}$1" previous='' paper ink label
  shift
  while (( $# )); do
    paper=${_zshockColors[$1]} ink=${_zshockColors[$2]} label=$3
    shift 3
    if [[ -n $previous ]]; then
      row+="%K{$paper}%F{$previous} "
    else
      row+="%F{$paper}"
    fi
    label=${label//[[:cntrl:]]/?}
    row+="%K{$paper}%F{$ink}${label//\%/%%}"
    previous=$paper
  done
  REPLY="$row%k%F{$previous}%b%f%k"$'\n'
}

# Keep the two ends around the marker in REPLY. For odd splits, favour the prefix.
_zshock_truncate() {
  local text=$1 marker=$OMZ_TRUNC_ELLIPSIS
  local -i limit=$2
  REPLY=$text
  (( limit > 0 && ${#text} > limit )) || return 0

  # If the marker would take up the whole field, keep the text instead.
  (( ${#marker} >= limit )) && marker=''
  local -i keep=$(( limit - ${#marker} )) left
  case $3 in
    start)  left=0 ;;
    middle) left=$(( (keep + 1) / 2 )) ;;
    end)    left=$keep ;;
  esac

  local -i right=$(( keep - left ))
  REPLY="${text:0:$left}${marker}"
  if (( right > 0 )); then
    REPLY+=${text[-right,-1]}
  fi
}

_zshock_cache_machine() {
  local REPLY userColor=canton cpus
  (( EUID == 0 )) && userColor=red

  _zshock_truncate "$USERNAME" "$OMZ_MAX_USER_LENGTH" end
  local -a fields=("$userColor" white "$REPLY")
  _zshock_truncate "${HOST%%.*}" "$OMZ_MAX_HOST_LENGTH" middle
  fields+=(navy white "$REPLY")
  if [[ -n $CPU_ARCH ]]; then
    fields+=(stripe white "$CPU_ARCH")
  fi
  if (( $+commands[nproc] )) && cpus=$(command nproc); then
    fields+=(red white "$cpus vCPUs")
  fi
  if [[ $HAS_NV_SMI == 1 && -n $NV_NAME ]]; then
    fields+=(mint ink "$NV_NAME")
  fi

  _zshock_ribbon '╭─' "${fields[@]}"
  typeset -g _zshockMachine=$REPLY
}

_zshock_git_read() {
  # Reserve time for termination. Check the formatted duration: zero disables timeout.
  local -F 6 remaining=$(( $1 - EPOCHREALTIME - ZSHOCK_GIT_KILL_GRACE ))
  (( $remaining > 0 )) || return 124
  shift
  command timeout -k "${ZSHOCK_GIT_KILL_GRACE}s" "${remaining}s" \
    git --no-optional-locks "$@" </dev/null 2>/dev/null
}

# Append to the precmd hook's local fields. Resolve HEAD before the worktree scan so
# even a timed-out status can display the branch. All Git calls share one deadline.
_zshock_git() {
  (( $+commands[git] && $+commands[timeout] )) || return 0
  local -F 6 deadline=$(( EPOCHREALTIME + OMZ_GIT_TIMEOUT ))
  local REPLY ref label change=''
  ref=$(_zshock_git_read "$deadline" symbolic-ref -q HEAD)
  case $? in
    0)
      _zshock_truncate "${ref#refs/heads/}" "$OMZ_MAX_GIT_REF_LENGTH" middle
      label="⭠ $REPLY"
      ;;
    1)
      if ! ref=$(_zshock_git_read "$deadline" rev-parse --short HEAD); then
        fields+=(unknown white '⚔')
        return 0
      fi
      _zshock_truncate "$ref" "$OMZ_MAX_GIT_REF_LENGTH" middle
      label="➦ $REPLY"
      ;;
    128) return 0 ;;  # Includes running outside a repository.
    *) fields+=(warning ink '⚠'); return 0 ;;
  esac

  # TODO: To restore per-repository opt-outs, skip status when
  # `git config --get oh-my-zsh.hide-dirty` prints 1. Charge that call to the same deadline.
  local -a flags=(--porcelain --no-renames)
  [[ $DISABLE_UNTRACKED_FILES_DIRTY == true ]] && flags+=(--untracked-files=no)
  if [[ $GIT_STATUS_IGNORE_SUBMODULES != git ]]; then
    flags+=("--ignore-submodules=${GIT_STATUS_IGNORE_SUBMODULES:-dirty}")
  fi

  # One byte proves a change. Don't capture a monorepo's entire list of filenames.
  # Closing the pipe early can give the writer SIGPIPE (141) on a large result.
  _zshock_git_read "$deadline" status "${flags[@]}" | read -u 0 -k 1 change
  local -i gitExit=${pipestatus[1]}
  if [[ -n $change ]] && (( gitExit == 0 || gitExit == 141 )); then
    fields+=(dirty ink "$label±")
  elif (( gitExit != 0 )); then
    fields+=(unknown white "$label")
  else
    fields+=(white ink "$label")
  fi
}

_zshock_preexec() {
  typeset -gF 6 _zshockStarted=$EPOCHREALTIME
}

_zshock_footer() {
  local -i code=$1 millis=$2 finished=$3
  local duration timestamp result="%F{${_zshockColors[mint]}}✔ 0"
  (( code != 0 )) && result="%F{${_zshockColors[warning]}}✘ $code"

  if (( millis < 60000 )); then
    printf -v duration '%d.%02ds' $(( millis / 1000 )) $(( millis / 10 % 100 ))
  else
    printf -v duration '%dm %02ds' $(( millis / 60000 )) $(( millis / 1000 % 60 ))
  fi
  strftime -s timestamp '%d-%b-%y %H:%M:%S' "$finished"
  local muted="%F{${_zshockColors[muted]}}" white="%F{${_zshockColors[white]}}"
  print -rP -- "%E${muted}╰─ $result  $white$duration  $muted$timestamp%b%f%k"
  print
}

_zshock_precmd() {
  local -i code=$?
  if (( ${+_zshockStarted} )); then
    local -F 6 finished=$EPOCHREALTIME
    local -i millis=$(( (finished - _zshockStarted) * 1000 ))
    unset _zshockStarted
    _zshock_footer "$code" "$millis" "$finished"
  fi

  local REPLY
  _zshock_truncate "${(%):-%~}" "$OMZ_MAX_DIR_LENGTH" start
  local -a fields=(band white "$REPLY")
  _zshock_git

  # commonrc disables uv's PS1 changes for automatic activation. Sourcing activate
  # directly saves the old PS1, even when the user selects the base environment.
  if [[ -n $VIRTUAL_ENV && ( $VIRTUAL_ENV != "$PYTHON_BASE_VENV_DIR" || -v _OLD_VIRTUAL_PS1 ) ]]; then
    fields+=(slate white "(${VIRTUAL_ENV:t})")
  fi

  local -i jobCount=${(%):-%j}
  if (( jobCount == 1 )); then
    fields+=(amber ink '1 job')
  elif (( jobCount > 1 )); then
    fields+=(amber ink "$jobCount jobs")
  fi

  _zshock_ribbon '╰─' "${fields[@]}"
  typeset -g _zshockContext=$REPLY
  PROMPT='${_zshockMachine}${_zshockContext}'
}

_zshock_cache_machine
add-zsh-hook preexec _zshock_preexec
add-zsh-hook precmd _zshock_precmd
