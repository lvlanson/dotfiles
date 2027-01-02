#!/usr/bin/env bash
# The one way to lock the screen: quick settings, SUPER + CTRL + L and hypridle.
# Nothing happens if it is locked already.
pidof hyprlock >/dev/null && exit 0
~/.config/hypr/scripts/update-lock-wallpaper.sh
# hyprlock.conf reads the bar's colours from here: an empty file is fine, a missing one isn't
mkdir -p ~/.local/state/hypr && touch ~/.local/state/hypr/hyprlock-accent.conf
exec hyprlock
