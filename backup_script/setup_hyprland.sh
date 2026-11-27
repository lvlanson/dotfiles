#! /bin/bash
source helper.sh

##################
#### PACKAGES ####
##################

fonts=(otf-geist-mono-nerd ttf-gohu-nerd ttf-inconsolata-nerd ttf-lekton-nerd)

flatpak=(com.discordapp.Discord
    org.telegram.desktop
    org.zotero.Zotero
    com.github.tchx84.Flatseal
    md.obsidian.Obsidian
    com.valvesoftware.Steam
    com.rtosta.zapzap
)


hyprland=(hyprland hyprpolkitagent hyprlock hypridle hyprsunset)
hyprland_aur=(aylurs-gtk-shell meson typescript sass 
              awww-git waypaper 
              walker elephant elephant-providerlist elephant-desktopapplications)
packages=(zsh git rust thunar adw-gtk-theme qt6-declarative qt6-svg qt6-quickcontrols2 bluetui playerctl socat loupe showtime gstreamer gst-plugins-base gst-plugins-good gst-plugin-gtk4 gst-plugins-bad-libs gst-plugins-bad gst-plugins-ugly gst-libav vte4 bottom xgd-utils)
aur_packages=(gnome-extensions-cli brave-bin wezterm-git gradia slurp grim termscp zapfast-bin zen-browser-bin)
nvim_packages=(nvim python-black python-isort stylua tree-sitter-cli 
    ripgrep npm pyright typescript-language-server fd)

cargopkg=(exa bat du-dust procs tealdeer skim ouch ytop rust_tree)

#############################
#### INSTALLING PACKAGES ####
#############################

echo updating system
sudo sed -i 's/^#Color/Color/' /etc/pacman.conf # enable colors in pacman
sudo pacman -Syuu
sudo pacman -S "${packages[@]}" "${fonts[@]}" "${nvim_packages[@]}" --noconfirm --noprogressbar

echo installing flatpaks...
flatpak update
flatpak install "${flatpak[@]}"

if cmd_exists paru; then
    echo paru exists...
else
    echo installing paru...
    sudo pacman -S --needed git base-devel
    git clone https://aur.archlinux.org/paru.git
    cd paru 
    makepkg -si
    cd ..
    sudo rm -r yay
fi

###############################################
############## INSTALLING CUSTUM ##############
###############################################

echo installing AUR packages...
yay -S "${aur_packages[@]}" --noconfirm --noprogressbar
echo installing cargo packages...
cargo install "${cargopkg[@]}"
tldr --update

############################################
############## SETTING UP ZSH ##############
############################################

echo changing shell to zsh
chsh -s $(which zsh)

# oh my zsh
sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"

# oh my zsh plugins
mkdir ~/.zsh_plugins
git clone --depth 1 -- https://github.com/marlonrichert/zsh-autocomplete.git ~/.zsh_plugins
zsh <(curl -s https://raw.githubusercontent.com/zap-zsh/zap/master/install.zsh) --branch release-v1
cp ./configs/.zshrc ~/.zshrc
zsh source ~/.zshrc

##########################
### Setting Up Ghostty ###
##########################

#if [ ! -d ~/.config/ghostty ]; then
#    mkdir ~/.config/ghostty
#fi
#
#cp ./configs/ghostty_config ~/.config/ghostty/config

#######################
### Setting Up Nvim ###
#######################

cp -r ./configs/nvim ~/.config/

###########
### git ###
###########

git config --global user.name "Thomas Davies"
git config --global user.email "epikur3er@googlemail.com"
git config --global core.editor vim

####################
### Applications ###
####################

# zotero
# running zotero once to setup its config folder

echo setting up zotero...
flatpak run org.zotero.Zotero --headless &>/dev/null
pid=$! # get pid
sleep 5 # wait 5 sec
kill pid # kill zotero
cp -r ./Zotero ~/

# mailspring
cp -r ./config/Mailspring ~/.config/

# obsidian

echo setting up obsidian...
obs_pth=~/Documents/HSMW/Obsidian/Personal
if [ ! -d $obs_pth ]; then
    mkdir -p $obs_pth
fi
git clone git@github.com:lvlanson/phd_notes.git $obs_pth

# system setup
sudo timedatectl set-timezone Europe/Berlin

# hyprland config
gsettings set org.gnome.desktop.interface color-scheme "prefer-dark"
gsettings set org.gnome.desktop.interface gtk-theme 'adw-gtk3-dark' && gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'

# music player
git clone https://github.com/Balthazzahr/omatunes
cd omatunes
cargo build --release
mkdir -p ~/.local/bin
cp target/release/omatunes ~/.local/bin/omatunes
cd ..
rm -r ./omatunes

# greeter pixie-sddm
git clone https://github.com/xCaptaiN09/pixie-sddm.git
cd pixie-sddm
sudo ./install.sh
cd ..
rm -r pixie-sddm
sudo cp ./configs/sddm/default.conf /etc/sddm.conf.d/theme.conf
sudo cp ./assets/eric.jpg /usr/share/sddm/pixie/assets/avatar.jpg
if grep -Fq "use24HourClock=false" /usr/share/sddm/themes/pixie/theme.conf; then
    sudo sed -i 's/use24HourClock=false/use24HourClock=true/' /usr/share/sddm/themes/pixie/theme.conf
else
    echo "\nuse24HourClock=true/" | sudo tee -a /usr/share/sddm/themes/pixie/theme.conf > /dev/nullk
sudo sed -i 's/use24HourClock=false/use24HourClock=true/' /usr/share/sddm/themes/pixie/theme.conf
sudo systemctl enable sddm

# hyprlock
mkdir ~/.local/share/fonts/ && cp ./assets/steelfish.outline-regular.otf ~/.local/share/fonts/

# hyprpolkitagent
systemctl --user enable --now hyprpolkitagent
systemctl --user start --now hyprpolkitagent

# hypridle
systemctl --user enable --now hypridle.service
systemctl --user enable --now hyprsunset.service
systemctl --user start --now hypridle.service
systemctl --user start --now hyprsunset.service

# walker
elephant service enable
systemctl --user enable --now elephant.service
systemctl --user start --now elephant.service

# setting up main applications
xdg-mime default org.gnome.Loupe.desktop image/jpeg image/gif image/png image/web
p 
