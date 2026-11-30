export PATH="$HOME/.local/bin:/opt/homebrew/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"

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

# Machine-specific, untracked
[[ -f ~/.zshrc.local ]] && source ~/.zshrc.local
