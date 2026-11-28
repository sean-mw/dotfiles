# Here rather than .zshrc so commands run over ssh find brew and ~/.local/bin too
typeset -U path
for brew in /opt/homebrew/bin/brew /home/linuxbrew/.linuxbrew/bin/brew; do
  [[ -x $brew ]] && eval "$($brew shellenv)"
done
path=(~/.local/bin $path)
