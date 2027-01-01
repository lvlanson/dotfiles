#!/usr/bin/env bash
# Points ~/.config/wallpaper/current_wp.jpg at the current wallpaper, which
# hyprlock uses as its blurred background. Run right before locking.

LINK="$HOME/.config/wallpaper/current_wp.jpg"
WAYPAPER="$HOME/.config/waypaper/config.ini"

image=$(awww query 2>/dev/null | sed -n 's|.*image: *||p' | head -n 1)

# awww is not running: use the wallpaper waypaper set last
if [ ! -f "$image" ]; then
    image=$(sed -n 's|^wallpaper *= *||p' "$WAYPAPER" 2>/dev/null | head -n 1)
    image=${image/#\~/$HOME}
fi

# nothing usable: keep the old link
[ -f "$image" ] || exit 0

# -T: always treat LINK as the link itself, never create one somewhere else
ln -sfrT -- "$image" "$LINK"
