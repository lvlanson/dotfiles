# Created by Zap installer
[ -f "${XDG_DATA_HOME:-$HOME/.local/share}/zap/zap.zsh" ] && source "${XDG_DATA_HOME:-$HOME/.local/share}/zap/zap.zsh"
# Lines configured by zsh-newuser-install
setopt extendedglob
# End of lines configured by zsh-newuser-install

# Loading OH MY ZSH
export ZSH="$HOME/.oh-my-zsh"

#############################
### Personal ZSH Settings ###
#############################
plug "zap-zsh/supercharge"
plug "zsh-users/zsh-autosuggestions"
plug "zsh-users/zsh-syntax-highlighting"
plug "hlissner/zsh-autopair"
plug "zsh-users/zsh-history-substring-search"
plug "MichaelAquilina/zsh-you-should-use"

source $ZSH/oh-my-zsh.sh

source <(fzf --zsh)

# Up/down search history for what's already typed
bindkey '^[[A' history-substring-search-up
bindkey '^[OA' history-substring-search-up
bindkey '^[[B' history-substring-search-down
bindkey '^[OB' history-substring-search-down

export EDITOR=nvim VISUAL=nvim

################
### Settings ###
################

alias vim=nvim
alias ls="eza --icons --group-directories-first"
alias la="ls -la"
alias cat=bat
alias du=dust
# alias tldr=tealdeer

# make !! execute last command on enter
unsetopt HIST_VERIFY

# Load and initialise completion system
autoload -Uz compinit
compinit

PATH=$PATH:~/.cargo/bin:~/.local/bin

# zsh theme: a git submodule of the dotfiles (abhiyan.zsh), stowed to ~/.zsh-theme
[ -f ~/.zsh-theme/zsh-theme.plugin.zsh ] && source ~/.zsh-theme/zsh-theme.plugin.zsh

# setting up grim 
export GRIM_DEFAULT_DIR="/tmp/grim/"
