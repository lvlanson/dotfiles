#!/usr/bin/env bash
# Steam Remote Play: while this PC streams a game, run it on a virtual 4K
# monitor and switch the real screens off. Started by modules/games.lua.
#
# Switching the screens off alone is not enough: Hyprland then stops asking
# windows for frames and the game drops to a few fps.
#
#   stream-display.sh        watch for streams (one instance)
#   stream-display.sh wake   switch the real screens on again (SUPER + F12)

VIRTUAL=STREAM # games.lua makes this the primary X11 monitor while it exists
MODE=3840x2160@120
POSITION=10000x0 # far right of the real screens
SINK=steam-streaming-playback # audio sink Steam creates for the time of a stream

real_monitors() { hyprctl monitors all -j | python3 -c '
import json, sys
print("\n".join(m["name"] for m in json.load(sys.stdin) if m["name"] != sys.argv[1]))' "$VIRTUAL"; }

screens() { # enable | disable
    local monitor
    for monitor in $(real_monitors); do
        hyprctl dispatch "hl.dsp.dpms({ action = \"$1\", monitor = \"$monitor\" })"
    done
}

is_streaming() { pactl list short sinks 2>/dev/null | grep -q "$SINK"; }

# games that are not on the virtual monitor yet (e.g. already running before)
collect_games() {
    local address
    for address in $(hyprctl clients -j | python3 -c '
import json, re, sys
for c in json.load(sys.stdin):
    if re.match(r"steam_app_\d+$", c["class"]) and c["at"][0] < 9000:
        print(c["address"])'); do
        hyprctl dispatch "hl.dsp.window.move({ monitor = \"$VIRTUAL\", window = \"address:$address\" })"
    done
}

start() {
    hyprctl output create headless "$VIRTUAL"
    hyprctl eval "hl.monitor({ output = \"$VIRTUAL\", mode = \"$MODE\", position = \"$POSITION\", scale = 1 })"
    sleep 0.5
    # without the virtual monitor the game would crawl: leave the screens on
    hyprctl monitors -j | grep -q "\"name\": \"$VIRTUAL\"" || return
    hyprctl dispatch "hl.dsp.focus({ monitor = \"$VIRTUAL\" })"
    screens disable
}

stop() {
    screens enable
    hyprctl output remove "$VIRTUAL"
}

if [ "$1" = wake ]; then
    screens enable
    exit
fi

command -v steam >/dev/null || exit 0 # optional, see setup_hyprland.sh

exec 9>"$XDG_RUNTIME_DIR/stream-display.lock"
flock -n 9 || exit 0
trap 'stop; exit' INT TERM
hyprctl monitors all -j | grep -q "\"name\": \"$VIRTUAL\"" && stop # left over from a crash

active=false
missed=0
while sleep 1; do
    if is_streaming; then
        missed=0
        if ! $active; then
            active=true
            start
        fi
        collect_games
    elif $active; then
        # Steam replaces the sink now and then: only stop when it stays away
        missed=$((missed + 1))
        if [ "$missed" -ge 3 ]; then
            active=false
            stop
        fi
    fi
done >/dev/null 2>&1
