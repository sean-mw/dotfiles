brew "stow"
brew "neovim"
brew "gh"
brew "lima" if OS.mac?
# statusline.sh needs it, and macOS before 15 doesn't ship it
brew "jq"
brew "lua-language-server"
brew "typescript"
brew "basedpyright"
brew "bash-language-server"
brew "shellcheck"
brew "vscode-langservers-extracted"
brew "yaml-language-server"

# Machine-specific, untracked
local_brewfile = File.expand_path("~/.Brewfile.local")
instance_eval(File.read(local_brewfile)) if File.exist?(local_brewfile)
