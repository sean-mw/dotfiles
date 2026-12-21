export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"

export EDITOR='nvim'

# History
HISTFILE=~/.zsh_history
HISTSIZE=10000
SAVEHIST=$HISTSIZE
setopt sharehistory hist_ignore_all_dups

# Completion
autoload -Uz compinit && compinit
zstyle ':completion:*' matcher-list 'm:{a-z}={A-Za-z}'
zstyle ':completion:*' menu select
zmodload zsh/complist
bindkey -M menuselect '^[[Z' reverse-menu-complete

# EDITOR=nvim would otherwise put zsh in vi mode
bindkey -e

PROMPT='%F{blue}%~%f %# '

# Markdown
mdv() {
  [[ -f $1 ]] || { print -u2 "usage: mdv FILE"; return 2 }
  if [[ -n $REX_BLOCK ]]; then
    rex split -b "$REX_BLOCK" --split=right --label "${1:t}" -- glow -t "${1:A}"
  else
    glow -p "$1"
  fi
}

# Machine-specific, untracked
[[ -f ~/.zshrc.local ]] && source ~/.zshrc.local
