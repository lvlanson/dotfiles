# Created by Zap installer
[ -f "${XDG_DATA_HOME:-$HOME/.local/share}/zap/zap.zsh" ] && source "${XDG_DATA_HOME:-$HOME/.local/share}/zap/zap.zsh"
# Lines configured by zsh-newuser-install
HISTFIL=~/.histfile
HISTSIZE=5000
SAVEHIST=1000
setopt extendedglob
bindkey -v
export KEYTIMEOUT=1
# End of lines configured by zsh-newuser-install

# Loading OH MY ZSH
export ZSH="$HOME/.oh-my-zsh"

#############################
### Personal ZSH Settings ###
#############################
plug "zap-zsh/supercharge"
plug "zsh-users/zsh-autosuggestions"
plug "zsh-users/zsh-syntax-highlighting"
plug "zsh-autopair"
plug "zsh-history-substring-search"
plug "zsh-you-should-use"

source $ZSH/oh-my-zsh.sh

################
### Settings ###
################

alias vim=nvim
alias ls="exa --icons --group-directories-first"
alias la="ls -la"
alias cat=bat
alias du=dust
alias find=fd
alias ps=procs
# alias tldr=tealdeer

# make !! execute last command on enter
unsetopt HIST_VERIFY

# Load and initialise completion system
autoload -Uz compinit
compinit

PATH=$PATH:~/.cargo/bin

# zsh theme
if [ ! -d ~/.zsh-theme ]; then
    git clone https://github.com/lvlanson/abhiyan.git ~/.zsh-theme
    echo source ~/.zsh-theme/zsh-theme.plugin.zsh >> ~/.zshrc
fi
source /home/thomas/.zsh-theme/zsh-theme.plugin.zsh
source /home/thomas/.zsh-theme/zsh-theme.plugin.zsh
source /home/thomas/.zsh-theme/zsh-theme.plugin.zsh

# setting up grim 
export GRIM_DEFAULT_DIR="/tmp/grim/"
