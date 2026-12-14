#!/bin/bash
# Rebuilds the Hyprland plugins for the installed Hyprland version, run after a Hyprland update.
#   hyprexpo     ~/.local/src/hyprexpo     -> ~/.local/lib/hyprland/hyprexpo.so
#   HyprCapture  ~/.local/src/hyprcapture  -> ~/.local/lib/hyprland/hyprcapture.so
#                                             + ~/.local/bin/hyprcapture-ui, hyprcapture-shot
#                patched with hyprcapture-theme.patch (colours from ~/.config/hyprcapture/palette.ini)
# install, not cp: overwriting a loaded .so in place can crash Hyprland
set -euo pipefail
lib="$HOME/.local/lib/hyprland"
# the running Hyprland, or the installed one (fresh install, Hyprland not started yet)
hypr_commit=$(hyprctl version -j 2>/dev/null | grep -oP '"commit": "\K[0-9a-f]+' \
    || Hyprland --version | grep -oP 'at commit \K[0-9a-f]+')

# hyprexpo: the latest hyprpm.toml lists the pin for every supported Hyprland commit
cd "$HOME/.local/src/hyprexpo"
git fetch --quiet --tags origin
git checkout --quiet --detach origin/master
pin=$(grep -oP "\[\"$hypr_commit\", \"\K[0-9a-f]+" hyprpm.toml || true)
git checkout --quiet "${pin:-origin/master}"
echo "building hyprexpo ${pin:-master} for hyprland $hypr_commit"
make clean >/dev/null 2>&1 || true
make all -j"$(nproc)"
install -Dm755 hyprexpo.so "$lib/hyprexpo.so"

# HyprCapture: master targets the latest Hyprland release (long build: OpenCV etc.)
cd "$HOME/.local/src/hyprcapture"
git fetch --quiet origin
git reset --quiet --hard  # drop the previous copy of the theme patch
git checkout --quiet --detach origin/master
echo "building HyprCapture $(git rev-parse --short HEAD)"
# theme patch: toolbar colours/font from ~/.config/hyprcapture/palette.ini
if ! git apply --3way "$HOME/.config/hypr/scripts/hyprcapture-theme.patch"; then
    git reset --quiet --hard
    echo "WARNING: hyprcapture-theme.patch no longer applies, building with the default look" >&2
fi
cmake -S . -B build-hyprpm -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF
nice cmake --build build-hyprpm --parallel "$(nproc)"
install -Dm755 build-hyprpm/libhyprcapture.so "$lib/hyprcapture.so"
install -Dm755 build-hyprpm/hyprcapture-ui "$HOME/.local/bin/hyprcapture-ui"
install -Dm755 build-hyprpm/hyprcapture-shot "$HOME/.local/bin/hyprcapture-shot"

# only when Hyprland is running
hyprctl reload >/dev/null 2>&1 || true
