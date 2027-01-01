#!/bin/bash
# Sets up a fresh Arch install with this Hyprland desktop: packages, the
# dotfiles (stowed), the ags shell (bar, notifications, polkit prompt, OSD),
# the Hyprland plugins (hyprexpo, HyprCapture), services and apps.
#
#   ./setup_hyprland.sh            run every step
#   ./setup_hyprland.sh plugins    run only the given steps (names: see STEPS below)
#   ./setup_hyprland.sh steam      optional, not part of a full run: Steam and game streaming
#   ./setup_hyprland.sh -v ...     show the full output instead of a status line
#
# Asks for the sudo password once and keeps it alive until the script ends.
# Each step's output goes to ~/.cache/dotfiles-setup/<date>/<step>.log; the
# terminal shows one status line per step, the end of the log of a failed step,
# and at the end every warning and failed step.
#
# Every step can be run again: installed packages are skipped, existing
# configs are moved to ~/.cache/dotfiles-backup-<date> before stowing.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DOTFILES=$(cd "$SCRIPT_DIR/.." && pwd)
BACKUP_DIR="$HOME/.cache/dotfiles-backup-$(date +%Y%m%d-%H%M%S)"
LOG_DIR="$HOME/.cache/dotfiles-setup/$(date +%Y%m%d-%H%M%S)"
VERBOSE=0

# makepkg.conf leaves MAKEFLAGS commented out, so AUR builds would use one core
export MAKEFLAGS="-j$(nproc)"
# a git clone that wants a password fails instead of waiting for input nobody sees
export GIT_TERMINAL_PROMPT=0

source "$SCRIPT_DIR/helper.sh"

# prints a warning into the step's log and keeps it for the summary at the end
warn() {
    echo "   WARNING: $*" >&2
    echo "[$CURRENT_STEP] $*" >>"$LOG_DIR/warnings"
}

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
    cliphist                        # clipboard history (autostart.lua, SUPER + SHIFT + V)
    power-profiles-daemon           # power profile in the settings window
    gnome-keyring                   # Secret Service (zapfast etc.), unlocked at login by sddm's PAM
    pipewire pipewire-pulse wireplumber bluez bluez-utils)

# ags shell: runtime libraries (the Astal libs come from the AUR, see ags_aur)
ags=(gtk4-layer-shell polkit libsoup3 dart-sass typescript npm
    mission-center      # opened from the system monitor island
    bottom              # btm, CTRL + ALT + Delete (hypr/modules/keybinds.lua)
    yt-dlp ffmpeg       # music downloader
    avahi               # Hue menu finds the bridge over mDNS (avahi-daemon, see step_services)
    libnotify)          # notify-send (battery warning)

# build dependencies of the Hyprland plugins (hyprexpo, HyprCapture)
plugin_build=(cmake meson cpio pkgconf nlohmann-json openssl icu lua glib2
    qt6-base qt6-svg qt6-wayland layer-shell-qt libpulse fftw)

# command line tools (aliased in .zshrc), prebuilt instead of built with cargo;
# eza is the maintained fork of exa (exa is unmaintained and gone from the repos)
cli_tools=(eza bat dust procs tealdeer skim ouch
    git-delta)      # git diffs, set as git's pager in step_apps

packages=(nautilus thunar loupe showtime adw-gtk-theme bluetui sddm
    termscp qt6-declarative discord gstreamer gst-plugins-base gst-plugins-good gst-plugin-gtk4 
    gst-plugins-bad-libs gst-plugins-bad gst-plugins-ugly gst-libav gnome-disk-utility btrfs-progs)

nvim_packages=(neovim python-black python-isort stylua tree-sitter-cli
    ripgrep pyright typescript-language-server fd fzf
    rust-analyzer lldb  # rustaceanvim: language server, debugger (nvim-dap)
    unzip python        # mason unpacks its downloads, ruff / basedpyright are pip installs
    openssh)            # remote-nvim

# installed one by one in this order, dependencies first: paru does not find an
# AUR dependency by what it provides (libastal-4-git needs `libastal-io`, which
# only libastal-io-git provides), it fails with "could not find all required
# packages" unless that package is already installed. aylurs-gtk-shell is the
# `ags` command itself (bar, notifications, polkit prompt, OSD), it comes last.
ags_aur=(libastal-io-git libastal-git libastal-4-git
    quarrel-git     # needed by libastal-notifd-git and libastal-mpris-git
    libastal-hyprland-git libastal-wireplumber-git libastal-bluetooth-git
    # needed by libastal-tray-git. Not appmenu-gtk-module from the repos: 26.11.1
    # greys out tray menu entries that leave out "enabled" (zapfast, discord)
    appmenu-glib-translator-git appmenu-gtk-module-git
    libastal-tray-git libastal-notifd-git libastal-apps-git libastal-mpris-git
    libastal-battery-git libastal-powerprofiles-git libastal-network-git
    libcava libastal-cava-git   # audio visualizer
    aylurs-gtk-shell-git)

aur_packages=(awww-git waypaper
    walker elephant elephant-providerlist elephant-desktopapplications
    wezterm-git zen-browser-bin brave-bin mullvad-vpn-bin shelly
    zapfast-bin gnome-extensions-cli cine)

flatpak=(org.telegram.desktop
    org.zotero.Zotero
    io.gitlab.adhami3310.Impression     # writes ISO images to USB sticks
    com.github.tchx84.Flatseal
    md.obsidian.Obsidian
    com.rtosta.zapzap
    com.github.taiko2k.tauonmb)

cargopkg=(rust_tree) # not in the repos

# optional `steam` step, the graphics driver is added there. The native Steam, not
# the flatpak: stream-display.sh and games.lua are only tested with this one.
steam_packages=(steam           # brings steam-devices: controller permissions
    ttf-liberation vulkan-tools
    xorg-xrandr                 # games.lua: games open on the primary X11 monitor
    libpulse python)            # stream-display.sh: pactl, reading hyprctl's json

# drive with the Steam library, mounted by the `steam` step where it is plugged in
GAMES_UUID=497ca50b-75ca-4c7a-ba5f-aad8aeda9f74
GAMES_DIR=/mnt/games

###############
#### STEPS ####
###############

step_system() {
    echo "== updating system"
    sudo sed -i 's/^#Color/Color/' /etc/pacman.conf # colors in pacman
    sudo pacman -Syu --noconfirm
    sudo pacman -S --needed --noconfirm "${base[@]}" "${fonts[@]}" "${hyprland[@]}" \
        "${ags[@]}" "${plugin_build[@]}" "${packages[@]}" "${nvim_packages[@]}" \
        "${cli_tools[@]}"
    sudo timedatectl set-timezone Europe/Berlin
}

step_aur() {
    if ! cmd_exists paru; then
        echo "== installing paru"
        local tmp
        tmp=$(mktemp -d)
        # the prebuilt paru-bin, compiling paru takes minutes
        git clone https://aur.archlinux.org/paru-bin.git "$tmp/paru"
        # build only, then install with our own sudo: `makepkg -i` runs `sudo -k pacman`,
        # and -k throws away the cached password, so it asked again where nobody sees it.
        # Its dependencies (git, pacman) are already there from step_system.
        (cd "$tmp/paru" && makepkg --noconfirm)
        # paru-bin-<version>, not a paru-bin-debug package makepkg may build next to it
        sudo pacman -U --noconfirm "$tmp"/paru/paru-bin-[0-9]*.pkg.tar.*
        rm -rf "$tmp"
    fi
    echo "== installing AUR packages"
    # mullvad-vpn-bin checks its .deb against Mullvad's signing key, which paru
    # does not import on its own ("unknown public key A26581F219C8314C")
    curl -fsSL https://mullvad.net/media/mullvad-code-signing.asc | gpg --import ||
        warn "importing Mullvad's signing key failed, mullvad-vpn-bin will not build"
    # one at a time, so a package that fails to build doesn't take the others with it
    local pkg failed=()
    for pkg in "${ags_aur[@]}" "${aur_packages[@]}"; do
        echo "== $pkg"
        paru -S --needed --noconfirm --skipreview "$pkg" || failed+=("$pkg")
    done
    if [ ${#failed[@]} -gt 0 ]; then
        warn "AUR packages failed: ${failed[*]} (search the log for '== <name>', retry with: paru -S <name>)"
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
            .git | .gitignore | .stow-local-ignore | .config | .local | backup_script | vivaldi | hypr.zip) continue ;;
        esac
        target="$HOME/${entry#"$DOTFILES"/}"
        if [ -e "$target" ] && [ ! -L "$target" ]; then
            mkdir -p "$BACKUP_DIR/$(dirname "${target#"$HOME"/}")"
            mv "$target" "$BACKUP_DIR/${target#"$HOME"/}"
            echo "   moved existing ${target#"$HOME"/} to $BACKUP_DIR"
        fi
    done
    # ~/.local must be a real directory: stow would otherwise link all of it into
    # the repo, and every app would write its data (keyrings, sessions) there
    mkdir -p "$HOME/.config" "$HOME/.local/share/applications"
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
    # wallpaper daemon, restarted when it crashes (awww has no service of its own)
    ln -sfn "$HOME/.config/hypr/systemd/awww-daemon.service" \
        "$HOME/.config/systemd/user/awww-daemon.service"
    systemctl --user daemon-reload
    systemctl --user enable --now hypridle.service
    # one that was started by hand would keep the service from starting
    systemctl --user is-active --quiet awww-daemon.service || awww kill 2>/dev/null || true
    systemctl --user enable --now awww-daemon.service ||
        warn "awww-daemon.service not enabled (is awww-git installed?)"
    # elephant and mullvad come from the AUR: if their build failed, warn and go on
    elephant service enable || true
    systemctl --user enable --now elephant.service ||
        warn "elephant.service not enabled (is elephant installed?)"
    # BlueZ only keeps pairing keys while a pairing agent is registered, and the
    # bar's bluetooth menu registers none: without this, paired devices are never
    # bonded and can't reconnect on their own
    sudo sed -i -e 's/^#\?AlwaysPairable *=.*/AlwaysPairable = true/' \
        -e 's/^#\?JustWorksRepairing *=.*/JustWorksRepairing = always/' /etc/bluetooth/main.conf
    sudo systemctl enable bluetooth.service
    sudo systemctl try-restart bluetooth.service
    sudo systemctl enable mullvad-daemon.service ||
        warn "mullvad-daemon.service not enabled (is mullvad-vpn-bin installed?)"
    sudo systemctl enable --now power-profiles-daemon.service
    # mDNS, the Hue menu in the bar discovers the bridge with it
    sudo systemctl enable --now avahi-daemon.service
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
        warn "systemd-networkd is enabled too, disable it (or NetworkManager) so they don't fight over the interfaces"
    fi
    sudo systemctl enable --now NetworkManager.service
}

step_zsh() {
    echo "== zsh"
    [ "$(getent passwd "$USER" | cut -d: -f7)" = "$(command -v zsh)" ] ||
        sudo chsh -s "$(command -v zsh)" "$USER" # sudo: no second password prompt
    # oh my zsh, without replacing the stowed .zshrc. ZSH set explicitly: the
    # installer refuses to run when ZSH is inherited from a zsh that runs this
    [ -d "$HOME/.oh-my-zsh" ] ||
        ZSH="$HOME/.oh-my-zsh" RUNZSH=no CHSH=no KEEP_ZSHRC=yes \
            sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"
    # zap plugin manager; its installer sources .zshrc, which clones the plugins
    local zap="${XDG_DATA_HOME:-$HOME/.local/share}/zap"
    [ -d "$zap" ] ||
        zsh <(curl -fsSL https://raw.githubusercontent.com/zap-zsh/zap/master/install.zsh) --branch release-v1 --keep
    [ -f "$zap/zap.zsh" ] || { echo "zap was not installed" >&2; return 1; }
    # plugins whose clone failed above are retried by zsh on its next start
    zsh -ic exit </dev/null || warn "zsh -i reported an error, open a terminal and check"
    [ "$SHELL" = "$(command -v zsh)" ] ||
        warn "zsh is the login shell from the next login on (log out of Hyprland and back in)"
}

step_apps() {
    echo "== apps"
    # hyprlock clock font
    install -Dm644 "$SCRIPT_DIR/assets/steelfish.outline-regular.otf" \
        "$HOME/.local/share/fonts/steelfish.outline-regular.otf"
    fc-cache -f >/dev/null

    tldr --update || true

    # dark gtk apps
    gsettings set org.gnome.desktop.interface gtk-theme 'adw-gtk3-dark'
    gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'

    # default image viewer
    xdg-mime default org.gnome.Loupe.desktop image/jpeg image/gif image/png image/webp

    # text and code files open in Neovim, in a new WezTerm window
    # (launcher: .local/share/applications/nvim-wezterm.desktop, stowed)
    xdg-mime default nvim-wezterm.desktop \
        text/plain text/x-log text/x-readme application/x-zerosize \
        text/x-diff text/x-patch \
        application/json application/x-yaml application/yaml application/toml text/x-toml \
        application/xml text/xml text/x-ini application/x-desktop \
        text/x-python text/x-python3 text/x-lua text/x-rust text/x-go \
        text/x-csrc text/x-chdr text/x-c++src text/x-c++hdr \
        text/x-shellscript application/x-shellscript text/x-makefile text/x-cmake \
        text/javascript application/javascript text/x-typescript text/css \
        text/x-tex text/markdown text/x-markdown

    # folders in Nautilus, every browser link in Zen
    xdg-mime default org.gnome.Nautilus.desktop inode/directory
    xdg-mime default zen.desktop x-scheme-handler/about x-scheme-handler/unknown

    # git
    git config --global user.name "Thomas Davies"
    git config --global user.email "epikur3er@googlemail.com"
    git config --global core.editor nvim
    git config --global push.autoSetupRemote true # plain `git push` works on a new branch
    # delta shows the diffs; only if it is installed, git diff and log fail without their pager
    if cmd_exists delta; then
        git config --global core.pager delta
        git config --global interactive.diffFilter 'delta --color-only'
        git config --global delta.navigate true # n / N jump between files
    else
        warn "delta is not installed, git keeps its default pager (run: $0 system apps)"
    fi

    # obsidian vault (needs the GitHub ssh key)
    local obs_pth=~/Documents/HSMW/Obsidian/Personal
    if [ ! -d "$obs_pth/.git" ]; then
        mkdir -p "$(dirname "$obs_pth")"
        GIT_SSH_COMMAND="ssh -o BatchMode=yes" git clone git@github.com:lvlanson/phd_notes.git "$obs_pth" ||
            warn "cloning the obsidian vault failed (ssh key set up?)"
    fi
}

# Tauon (music player, flatpak): its settings, keybinds and the Hyprland theme
# from assets/tauon. Copied, not stowed: Tauon writes its config back when it
# closes, and the flatpak only sees its own folder. A config that is already
# there and differs is moved to the backup first. Library and playlists
# (state.p) are not part of it.
step_tauon() {
    echo "== tauon settings"
    local app=com.github.taiko2k.tauonmb
    if ! flatpak info "$app" >/dev/null 2>&1; then
        warn "tauon is not installed (flatpak step), its settings were skipped"
        return
    fi
    if pgrep -f "$app" >/dev/null; then
        warn "tauon was running: close it, then run: $0 tauon (it saves its own settings over these when it closes)"
        return
    fi
    local src="$SCRIPT_DIR/assets/tauon"
    local config="$HOME/.var/app/$app/config/TauonMusicBox"
    local data="$HOME/.var/app/$app/data/TauonMusicBox"
    local file
    mkdir -p "$config" "$data/theme"
    for file in tauon.conf input.txt; do
        if [ -f "$config/$file" ] && ! cmp -s "$src/$file" "$config/$file"; then
            mkdir -p "$BACKUP_DIR/tauon"
            mv "$config/$file" "$BACKUP_DIR/tauon/$file"
            echo "   moved existing $file to $BACKUP_DIR/tauon"
        fi
        install -Dm644 "$src/$file" "$config/$file"
    done
    install -Dm644 "$src/Hyprland.ttheme" "$data/theme/Hyprland.ttheme"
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

# optional: Steam, set up to stream games from this PC with Remote Play. The
# Hyprland side (games.lua, stream-display.sh) comes with the dotfiles.
# Left to do by hand in Steam:
#   - this PC: log in, Settings > Storage: add /mnt/games/SteamLibrary
#   - the PC that is streamed to: Settings > Remote Play > advanced client
#     options: turn on PyroWave (no blocky dark areas, needs wired gigabit)
#   - Cyberpunk 2077, launch options: %command% --launcher-skip
step_steam() {
    echo "== multilib repo (Steam is 32 bit)"
    if ! grep -q '^\[multilib\]' /etc/pacman.conf; then
        sudo sed -i '/^#\[multilib\]$/,/^#Include/ s/^#//' /etc/pacman.conf
    fi

    # name the driver: with --noconfirm pacman would take the first package that
    # provides one, which may be for another graphics card
    local drivers=() vendors
    vendors=$(cat /sys/class/drm/card*/device/vendor)
    [[ $vendors != *0x1002* ]] || drivers+=(vulkan-radeon lib32-vulkan-radeon)
    [[ $vendors != *0x8086* ]] || drivers+=(vulkan-intel lib32-vulkan-intel)
    [[ $vendors != *0x10de* ]] || drivers+=(nvidia-utils lib32-nvidia-utils)
    if [ ${#drivers[@]} -eq 0 ]; then
        echo "no AMD, Intel or NVIDIA graphics card found, install its lib32 Vulkan driver first" >&2
        return 1
    fi

    echo "== installing Steam, drivers: ${drivers[*]}"
    # -u too: a new repo without a full update would be a partial upgrade
    sudo pacman -Syu --needed --noconfirm "${steam_packages[@]}" "${drivers[@]}"
    if flatpak info com.valvesoftware.Steam >/dev/null 2>&1; then
        warn "Steam is installed as a flatpak too, remove it with: flatpak uninstall com.valvesoftware.Steam"
    fi

    echo "== controller: let Steam create virtual gamepads (/dev/uinput)"
    # the rule comes with steam-devices, this applies it without a reboot
    sudo udevadm control --reload
    if sudo modprobe uinput; then
        sudo udevadm trigger --action=change /dev/uinput
    else
        warn "uinput could not be loaded (kernel just updated?), controllers work after a reboot"
    fi

    echo "== games drive"
    if [ ! -e "/dev/disk/by-uuid/$GAMES_UUID" ]; then
        echo "   not plugged in, skipping"
    elif grep -q "^UUID=$GAMES_UUID[[:space:]]" /etc/fstab; then
        echo "   already in /etc/fstab"
    else
        sudo cp /etc/fstab "/etc/fstab.bak-$(date +%Y%m%d-%H%M%S)"
        # nofail: the PC still boots without the drive
        printf '\nUUID=%s %s btrfs rw,noatime,compress=no,discard=async,nofail,x-systemd.device-timeout=10s 0 0\n' \
            "$GAMES_UUID" "$GAMES_DIR" | sudo tee -a /etc/fstab >/dev/null
        sudo mkdir -p "$GAMES_DIR"
        sudo systemctl daemon-reload
        sudo mount "$GAMES_DIR" || warn "mounting $GAMES_DIR failed (already mounted elsewhere?)"
    fi

    [ -e "$HOME/.config/hypr/scripts/stream-display.sh" ] ||
        warn "the dotfiles are not linked yet, run: $0 dotfiles"
}

# order matters: dotfiles before plugins (update-plugins.sh and the theme patch live in the dotfiles)
STEPS=(system aur flatpak cargo dotfiles plugins services laptop zsh apps tauon sddm)
OPTIONAL_STEPS=(steam) # only run when named

if [ "${1:-}" = "-v" ] || [ "${1:-}" = "--verbose" ]; then
    VERBOSE=1
    shift
fi
if [ $# -eq 0 ]; then
    set -- "${STEPS[@]}"
fi
for step in "$@"; do
    if ! declare -F "step_$step" >/dev/null; then
        echo "unknown step: $step (steps: ${STEPS[*]}, optional: ${OPTIONAL_STEPS[*]})" >&2
        exit 1
    fi
done

mkdir -p "$LOG_DIR"
touch "$LOG_DIR/warnings"

# the password once, then refresh the sudo timestamp until the script exits
sudo -v || exit 1
(while kill -0 "$$" 2>/dev/null; do
    sudo -n true
    sleep 50
done) 2>/dev/null &
SUDO_KEEPALIVE=$!
trap 'kill "$SUDO_KEEPALIVE" 2>/dev/null' EXIT

fmt_time() { printf '%dm%02ds' $(($1 / 60)) $(($1 % 60)); }

# one line that shows the step's elapsed time and the last line of its log
show_progress() {
    local pid=$1 log=$2 start=$SECONDS line width
    while kill -0 "$pid" 2>/dev/null; do
        if [ -t 1 ]; then
            line=$(tail -n1 "$log" 2>/dev/null)
            line=${line##*$'\r'} # progress bars redraw with \r: keep the last frame
            line=$(sed 's/\x1b\[[0-9;?]*[a-zA-Z]//g' <<<"$line")
            width=$(($(tput cols) - 28))
            [ $width -gt 10 ] || width=10
            printf '\r\033[K==> %-9s %7s  %s' "$CURRENT_STEP" "$(fmt_time $((SECONDS - start)))" "${line:0:width}"
        fi
        sleep 1
    done
    [ -t 1 ] && printf '\r\033[K'
}

# runs a step with its output in its log and sets STEP_FAILED. It is never
# called inside an `if` or `||` (bash turns off `set -e` there, even in a
# subshell), so `set -e` stops a step at its first error.
run_step() {
    local log="$LOG_DIR/$1.log" start=$SECONDS rc pid
    export CURRENT_STEP=$1
    set +e
    if [ "$VERBOSE" = 1 ]; then
        echo "==> $1"
        (set -e; "step_$1") </dev/null 2>&1 | tee "$log"
        rc=${PIPESTATUS[0]}
    else
        (set -e; "step_$1") </dev/null >"$log" 2>&1 &
        pid=$!
        show_progress "$pid" "$log"
        wait "$pid"
        rc=$?
    fi
    set -e
    if [ $rc -eq 0 ]; then
        printf '==> %-9s ok      %s\n' "$1" "$(fmt_time $((SECONDS - start)))"
        STEP_FAILED=0
        return
    fi
    STEP_FAILED=1
    printf '==> %-9s FAILED  %s (exit %d), last lines of %s:\n' "$1" "$(fmt_time $((SECONDS - start)))" "$rc" "$log" >&2
    [ "$VERBOSE" = 1 ] || tail -n 25 "$log" | sed 's/^/      | /' >&2
}

echo "logs: $LOG_DIR"
failed_steps=()
for step in "$@"; do
    run_step "$step"
    [ "$STEP_FAILED" = 0 ] || failed_steps+=("$step")
done

if [ -s "$LOG_DIR/warnings" ]; then
    echo
    echo "== warnings:"
    sed 's/^/   /' "$LOG_DIR/warnings"
fi
if [ ${#failed_steps[@]} -gt 0 ]; then
    echo
    echo "== failed: ${failed_steps[*]}" >&2
    echo "   logs in $LOG_DIR; after fixing, run only those: $0 ${failed_steps[*]}" >&2
    exit 1
fi

echo
echo "== done. Log in to Hyprland from sddm; after a Hyprland update run"
echo "   bash ~/.config/hypr/scripts/update-plugins.sh"
