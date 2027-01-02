// Night light: a warmer screen in the evening, through hyprsunset. It is
// switched with its tile in quick settings, or by the clock (settings window:
// Display). By the clock it only acts when the time is reached, so switching
// it off by hand during the night lasts until the next evening.
import { execAsync } from "ags/process";
import { timeout } from "ags/time";
import GLib from "gi://GLib?version=2.0";
import { getSettings, onSettingsChanged } from "../Settings/store";

export const NIGHT_ICON = "\u{F0594}";

let on = false;
const listeners: Array<() => void> = [];

export function nightLightOn(): boolean {
    return on;
}

export function onNightLightChanged(listener: () => void) {
    listeners.push(listener);
}

async function running(): Promise<boolean> {
    return execAsync(["pidof", "hyprsunset"]).then(() => true, () => false);
}

async function apply() {
    try {
        if (!await running()) {
            if (!on) return;
            // by Hyprland, so it isn't tied to the bar; without a colour change at first
            await execAsync(["hyprctl", "dispatch", "hl.dsp.exec_cmd('hyprsunset --identity')"]);
            await new Promise<void>(resolve => timeout(500, resolve));
        }
        await execAsync(["hyprctl", "hyprsunset", ...(on ? ["temperature", String(getSettings().nightTemperature)] : ["identity"])]);
    } catch (err) {
        print("night light failed:", err);
    }
}

export function setNightLight(state: boolean) {
    if (state === on) return;
    on = state;
    apply();
    for (const listener of listeners) listener();
}

// is it night, by the times in the settings (they may span midnight)
function isNight(): boolean {
    const { nightFrom, nightUntil } = getSettings();
    const now = GLib.DateTime.new_now_local();
    const minute = now.get_hour() * 60 + now.get_minute();
    return nightFrom <= nightUntil ? minute >= nightFrom && minute < nightUntil : minute >= nightFrom || minute < nightUntil;
}

export function startNightLight() {
    let night = isNight();
    // the bar restarted while it was on, or it is night already
    // (switched off, hyprsunset keeps the temperature but says identity: true)
    execAsync(["hyprctl", "hyprsunset", "identity", "get"]).then(out => {
        if (out.trim() === "false") setNightLight(true);
    }).catch(() => {}).finally(() => {
        if (getSettings().nightAuto && night) setNightLight(true);
    });
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
        const now = isNight();
        if (now !== night && getSettings().nightAuto) setNightLight(now);
        night = now;
        return GLib.SOURCE_CONTINUE;
    });
    onSettingsChanged((settings, changed) => {
        if (changed.includes("nightTemperature") && on) apply();
        if (changed.some(key => ["nightAuto", "nightFrom", "nightUntil"].includes(key))) {
            night = isNight();
            if (settings.nightAuto) setNightLight(night);
        }
    });
}
