#!/bin/bash
# Sets up a fresh Arch install with this Hyprland desktop: packages, the
# dotfiles (stowed), the ags shell (bar, notifications, polkit prompt, OSD),
# the Hyprland plugins (hyprexpo, HyprCapture), services and apps.
#
#   ./setup_hyprland.sh            run every step
#   ./setup_hyprland.sh plugins    run only the given steps (names: see STEPS below)
#
# Every step can be run again: installed packages are skipped, existing
# configs are moved to ~/.cache/dotfiles-backup-<date> before stowing.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DOTFILES=$(cd "$SCRIPT_DIR/.." && pwd)
BACKUP_DIR="$HOME/.cache/dotfiles-backup-$(date +%Y%m%d-%H%M%S)"

source "$SCRIPT_DIR/helper.sh"

##################
#### PACKAGES ####
##################

base=(base-devel git stow zsh rust xdg-utils flatpak curl)

fonts=(otf-geist-mono-nerd          # terminal, hyprlock
    ttf-nerd-fonts-symbols-mono     # terminal fallback for icons
    ttf-jetbrains-mono noto-fonts-emoji
    adwaita-fonts                   # ags / gtk
    ttf-gohu-nerd ttf-inconsolata-nerd ttf-lekton-nerd)

hyprland=(hyprland hyprlock hypridle hyprsunset
    xdg-desktop-portal-hyprland xdg-desktop-portal-gtk qt6-wayland
    wl-clipboard grim slurp playerctl brightnessctl socat
    power-profiles-daemon           # power profile in the settings window
    pipewire pipewire-pulse wireplumber bluez bluez-utils)

# ags shell: runtime libraries (the Astal libs come from the AUR, see ags_aur)
ags=(gtk4-layer-shell polkit libsoup3 vte4 dart-sass typescript npm
    bottom          # system monitor island
    yt-dlp ffmpeg)  # music downloader

# build dependencies of the Hyprland plugins (hyprexpo, HyprCapture)
plugin_build=(cmake meson cpio pkgconf nlohmann-json openssl icu lua glib2
    qt6-base qt6-svg qt6-wayland layer-shell-qt libpulse fftw)

packages=(nautilus thunar loupe showtime adw-gtk-theme bluetui sddm
    gradia termscp qt6-declarative
    gstreamer gst-plugins-base gst-plugins-good gst-plugin-gtk4 gst-plugins-bad-libs
    gst-plugins-bad gst-plugins-ugly gst-libav)

nvim_packages=(neovim python-black python-isort stylua tree-sitter-cli
    ripgrep pyright typescript-language-server fd)

ags_aur=(aylurs-gtk-shell-git
    libastal-4-git libastal-io-git libastal-gjs-git
    libastal-hyprland-git libastal-wireplumber-git libastal-bluetooth-git
    libastal-tray-git libastal-notifd-git libastal-apps-git libastal-mpris-git
    libastal-battery-git libastal-powerprofiles-git libastal-network-git)

aur_packages=(awww-git waypaper
    walker elephant elephant-providerlist elephant-desktopapplications
    wezterm-git zen-browser-bin brave-bin mullvad-vpn-bin shelly
    zapfast-bin gnome-extensions-cli)

flatpak=(com.discordapp.Discord
    org.telegram.desktop
    org.zotero.Zotero
    com.github.tchx84.Flatseal
    md.obsidian.Obsidian
    com.valvesoftware.Steam
    com.rtosta.zapzap)

cargopkg=(exa bat du-dust procs tealdeer skim ouch ytop rust_tree)

###############
#### STEPS ####
###############

step_system() {
    echo "== updating system"
    sudo sed -i 's/^#Color/Color/' /etc/pacman.conf # colors in pacman
    sudo pacman -Syu --noconfirm
    sudo pacman -S --needed --noconfirm "${base[@]}" "${fonts[@]}" "${hyprland[@]}" \
        "${ags[@]}" "${plugin_build[@]}" "${packages[@]}" "${nvim_packages[@]}"
    sudo timedatectl set-timezone Europe/Berlin
}

step_aur() {
    if ! cmd_exists paru; then
        echo "== installing paru"
        local tmp
        tmp=$(mktemp -d)
        git clone https://aur.archlinux.org/paru.git "$tmp/paru"
        (cd "$tmp/paru" && makepkg -si --noconfirm)
        rm -rf "$tmp"
    fi
    echo "== installing AUR packages"
    # one at a time, so a package that fails to build doesn't take the others with it
    local pkg failed=()
    for pkg in "${ags_aur[@]}" "${aur_packages[@]}"; do
        paru -S --needed --noconfirm "$pkg" || failed+=("$pkg")
    done
    if [ ${#failed[@]} -gt 0 ]; then
        echo "   WARNING: these AUR packages failed: ${failed[*]}" >&2
        echo "   retry one with: paru -S ${failed[0]}" >&2
        return 1
    fi
}

step_flatpak() {
    echo "== installing flatpaks"
    flatpak install -y --noninteractive flathub "${flatpak[@]}"
}

step_cargo() {
    echo "== installing cargo packages"
    cargo install "${cargopkg[@]}"
    "$HOME/.cargo/bin/tldr" --update || true
}

# links the dotfiles into ~ (hypr, ags, hyprcapture, nvim, walker, .zshrc, .wezterm.lua, ...)
step_dotfiles() {
    echo "== stowing dotfiles from $DOTFILES"
    # the zsh theme is a submodule, empty after a clone without --recursive
    git -C "$DOTFILES" submodule update --init --recursive
    # move anything in the way (e.g. the default config Hyprland writes) to the backup
    local entry target
    for entry in "$DOTFILES"/.config/* "$DOTFILES"/.[!.]*; do
        case "$(basename "$entry")" in
            .git | .gitignore | .stow-local-ignore | .config | backup_script | vivaldi | hypr.zip) continue ;;
        esac
        target="$HOME/${entry#"$DOTFILES"/}"
        if [ -e "$target" ] && [ ! -L "$target" ]; then
            mkdir -p "$BACKUP_DIR/$(dirname "${target#"$HOME"/}")"
            mv "$target" "$BACKUP_DIR/${target#"$HOME"/}"
            echo "   moved existing ${target#"$HOME"/} to $BACKUP_DIR"
        fi
    done
    mkdir -p "$HOME/.config"
    (cd "$DOTFILES" && stow --restow --target="$HOME" .)
}

# hyprexpo (workspace overview) and HyprCapture (screenshots), built for the installed Hyprland
step_plugins() {
    echo "== building Hyprland plugins"
    mkdir -p "$HOME/.local/src"
    [ -d "$HOME/.local/src/hyprexpo" ] ||
        git clone https://github.com/sandwichfarm/hyprexpo "$HOME/.local/src/hyprexpo"
    [ -d "$HOME/.local/src/hyprcapture" ] ||
        git clone https://github.com/gfhdhytghd/HyprCapture "$HOME/.local/src/hyprcapture"
    # builds both, applies the theme patch and installs to ~/.local/lib/hyprland, ~/.local/bin
    bash "$HOME/.config/hypr/scripts/update-plugins.sh"
}

step_services() {
    echo "== services"
    # ags is the notification daemon and the polkit agent: keep the others from taking over
    systemctl --user disable --now hyprpolkitagent.service 2>/dev/null || true
    systemctl --user mask swaync.service
    systemctl --user disable --now dunst.service mako.service 2>/dev/null || true

    # the drop-in makes hypridle read the settings window's timeouts; a link to the
    # file with an absolute path, systemd ignores a drop-in directory linked by stow
    mkdir -p "$HOME/.config/systemd/user/hypridle.service.d"
    ln -sfn "$HOME/.config/hypr/systemd/hypridle-settings.conf" \
        "$HOME/.config/systemd/user/hypridle.service.d/settings.conf"
    systemctl --user daemon-reload
    systemctl --user enable --now hypridle.service
    # elephant and mullvad come from the AUR: if their build failed, warn and go on
    elephant service enable || true
    systemctl --user enable --now elephant.service ||
        echo "   WARNING: elephant.service not enabled (is elephant installed?)" >&2
    sudo systemctl enable bluetooth.service
    sudo systemctl enable mullvad-daemon.service ||
        echo "   WARNING: mullvad-daemon.service not enabled (is mullvad-vpn-bin installed?)" >&2
    sudo systemctl enable --now power-profiles-daemon.service
}

# only on machines with a battery: Wi-Fi through NetworkManager (a desktop on a
# cable keeps systemd-networkd). Battery, brightness, touchpad and idle are in
# the bar's settings window (gear in quick settings).
step_laptop() {
    if ! compgen -G "/sys/class/power_supply/BAT*" >/dev/null; then
        echo "== no battery, skipping the laptop step"
        return
    fi
    echo "== laptop: NetworkManager for Wi-Fi"
    sudo pacman -S --needed --noconfirm networkmanager
    if systemctl is-enabled --quiet systemd-networkd.service 2>/dev/null; then
        echo "   systemd-networkd is enabled too, disable it (or NetworkManager) so they don't fight over the interfaces"
    fi
    sudo systemctl enable --now NetworkManager.service
}

step_zsh() {
    echo "== zsh"
    [ "$(getent passwd "$USER" | cut -d: -f7)" = "$(command -v zsh)" ] || chsh -s "$(command -v zsh)"
    # oh my zsh, without replacing the stowed .zshrc
    [ -d "$HOME/.oh-my-zsh" ] ||
        RUNZSH=no CHSH=no KEEP_ZSHRC=yes sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"
    # zap plugin manager, the plugins themselves are installed on the first zsh start
    [ -d "${XDG_DATA_HOME:-$HOME/.local/share}/zap" ] ||
        zsh <(curl -s https://raw.githubusercontent.com/zap-zsh/zap/master/install.zsh) --branch release-v1 --keep
}

step_apps() {
    echo "== apps"
    # music player
    if [ ! -x "$HOME/.local/bin/omatunes" ]; then
        local tmp
        tmp=$(mktemp -d)
        git clone https://github.com/Balthazzahr/omatunes "$tmp/omatunes"
        (cd "$tmp/omatunes" && cargo build --release)
        install -Dm755 "$tmp/omatunes/target/release/omatunes" "$HOME/.local/bin/omatunes"
        rm -rf "$tmp"
    fi

    # hyprlock clock font
    install -Dm644 "$SCRIPT_DIR/assets/steelfish.outline-regular.otf" \
        "$HOME/.local/share/fonts/steelfish.outline-regular.otf"
    fc-cache -f >/dev/null

    # dark gtk apps
    gsettings set org.gnome.desktop.interface gtk-theme 'adw-gtk3-dark'
    gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'

    # default image viewer
    xdg-mime default org.gnome.Loupe.desktop image/jpeg image/gif image/png image/webp

    # git
    git config --global user.name "Thomas Davies"
    git config --global user.email "epikur3er@googlemail.com"
    git config --global core.editor nvim

    # obsidian vault (needs the GitHub ssh key)
    local obs_pth=~/Documents/HSMW/Obsidian/Personal
    if [ ! -d "$obs_pth/.git" ]; then
        mkdir -p "$(dirname "$obs_pth")"
        git clone git@github.com:lvlanson/phd_notes.git "$obs_pth" ||
            echo "   WARNING: cloning the obsidian vault failed (ssh key set up?)" >&2
    fi
}

# login screen: pixie sddm theme with the avatar that hyprlock shows too
step_sddm() {
    echo "== sddm"
    local theme=/usr/share/sddm/themes/pixie
    if [ ! -d "$theme" ]; then
        local tmp
        tmp=$(mktemp -d)
        git clone https://github.com/xCaptaiN09/pixie-sddm.git "$tmp/pixie-sddm"
        (cd "$tmp/pixie-sddm" && sudo ./install.sh)
        rm -rf "$tmp"
    fi
    sudo mkdir -p /etc/sddm.conf.d
    printf '[Theme]\nCurrent=pixie\n' | sudo tee /etc/sddm.conf.d/theme.conf >/dev/null
    sudo install -Dm644 "$SCRIPT_DIR/assets/eric.jpg" "$theme/assets/avatar.jpg"
    if grep -q '^use24HourClock=' "$theme/theme.conf"; then
        sudo sed -i 's/^use24HourClock=.*/use24HourClock=true/' "$theme/theme.conf"
    else
        echo "use24HourClock=true" | sudo tee -a "$theme/theme.conf" >/dev/null
    fi
    sudo systemctl enable sddm.service
}

# order matters: dotfiles before plugins (update-plugins.sh and the theme patch live in the dotfiles)
STEPS=(system aur flatpak cargo dotfiles plugins services laptop zsh apps sddm)

if [ $# -eq 0 ]; then
    set -- "${STEPS[@]}"
fi
for step in "$@"; do
    if ! declare -F "step_$step" >/dev/null; then
        echo "unknown step: $step (steps: ${STEPS[*]})" >&2
        exit 1
    fi
done
# a failed step is reported and the next one still runs. Each step runs in a
# subshell outside any `if`, so `set -e` still stops a step at its first error.
failed_steps=()
for step in "$@"; do
    set +e
    (set -e; "step_$step")
    rc=$?
    set -e
    if [ $rc -ne 0 ]; then
        echo "!! step '$step' failed (exit $rc), continuing with the next step" >&2
        failed_steps+=("$step")
    fi
done

if [ ${#failed_steps[@]} -gt 0 ]; then
    echo "== finished with errors in: ${failed_steps[*]}" >&2
    echo "   fix the error above, then run only those again: $0 ${failed_steps[*]}" >&2
    exit 1
fi

echo "== done. Log in to Hyprland from sddm; after a Hyprland update run"
echo "   bash ~/.config/hypr/scripts/update-plugins.sh"
