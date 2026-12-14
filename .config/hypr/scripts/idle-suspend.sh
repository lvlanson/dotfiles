#!/bin/sh
# Suspend after idling, called by the hypridle.conf the settings window writes.
# "battery": only while running on battery, never on AC or on a machine
# without a battery.
if [ "$1" = battery ]; then
    has_battery=0
    for supply in /sys/class/power_supply/*; do
        [ -f "$supply/type" ] || continue
        case "$(cat "$supply/type")" in
            Battery) has_battery=1 ;;
            Mains) [ "$(cat "$supply/online" 2>/dev/null)" = 1 ] && exit 0 ;;
        esac
    done
    [ "$has_battery" = 1 ] || exit 0
fi
exec systemctl suspend
