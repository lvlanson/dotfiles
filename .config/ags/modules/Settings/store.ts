// Settings of the settings window (settings.ts). They belong to this machine,
// not to the dotfiles, so they live in ~/.local/state/ags/settings.json and a
// laptop and a desktop can differ. What Hyprland and hypridle need is written
// next to their own state:
//   ~/.local/state/hypr/device-settings.lua   touchpad (hypr/modules/device-settings.lua)
//   ~/.local/state/hypr/hypridle.conf         idle timeouts (systemd drop-in for hypridle)
import { execAsync } from "ags/process";
import GLib from "gi://GLib?version=2.0";

export type BatteryMode = "auto" | "always" | "never";

export interface Settings {
    // bar
    battery: BatteryMode
    batteryPercent: boolean
    lowBatteryWarning: boolean
    barScale: number            // size of the bar, 1 = the original size
    // system monitor: what its island shows, just an icon with all of them off
    monitorCpu: boolean
    monitorMemory: boolean
    monitorGpu: boolean
    monitorTemp: boolean
    monitorPower: boolean
    monitorNetwork: boolean
    monitorGraphs: boolean      // how it shows them (not the temperature and power): graph, number or both
    monitorNumbers: boolean
    visualizer: boolean         // the spectrum island (SUPER + SHIFT + A)
    visualizerHyper: boolean    // its bars always glow (right click on it)
    // look (theme.ts)
    accentMode: "ice" | "custom" | "wallpaper"
    accentCustom: string        // "#rrggbb"
    glow: "full" | "active" | "neon" | "under" | "off"
    // quick settings: the tiles shown, in their order (QuickSettings/tiles.ts)
    tiles: string[]
    // notifications, in seconds, 0 = never (Notifications/notifications.ts)
    popupTime: number           // a popup leaves the screen
    notificationTime: number    // a notification leaves the panel
    // clock
    clockDate: boolean
    nowPlaying: boolean         // the title of what is playing, next to the clock
    // night light (nightLight.ts)
    nightTemperature: number    // K, lower = warmer
    nightAuto: boolean          // on and off by the clock
    nightFrom: number           // minutes after midnight
    nightUntil: number
    gameAuto: boolean           // game mode starts with a Steam game (GameMode/gameMode.ts)
    // touchpad
    tapToClick: boolean
    naturalScroll: boolean
    disableWhileTyping: boolean
    swipe: boolean
    // idle, in seconds, 0 = never
    dimAfter: number
    lockAfter: number
    screenOffAfter: number      // SCREEN_OFF_WITH_LOCK: 10 s after locking
    suspendAfter: number
    suspendOnlyOnBattery: boolean
}

export const SCREEN_OFF_WITH_LOCK = -1;

// the same as before the settings existed (hypr/hypridle.conf)
const DEFAULTS: Settings = {
    battery: "auto",
    batteryPercent: true,
    lowBatteryWarning: true,
    barScale: 1,
    monitorCpu: true,
    monitorMemory: true,
    monitorGpu: false,
    monitorTemp: true,
    monitorPower: true,
    monitorNetwork: true,
    monitorGraphs: true,
    monitorNumbers: true,
    visualizer: true,
    visualizerHyper: false,
    accentMode: "ice",
    accentCustom: "#b7f3ff",
    glow: "full",
    tiles: ["wifi", "vpn", "bluetooth", "lights", "caffeine", "dnd", "night", "power", "screenshot", "visualizer", "game", "record"],
    popupTime: 6,
    notificationTime: 0,
    clockDate: true,
    nowPlaying: true,
    nightTemperature: 4000,
    nightAuto: false,
    nightFrom: 21 * 60,
    nightUntil: 7 * 60,
    gameAuto: true,
    tapToClick: true,
    naturalScroll: false,
    disableWhileTyping: true,
    swipe: true,
    dimAfter: 60,
    lockAfter: 300,
    screenOffAfter: SCREEN_OFF_WITH_LOCK,
    suspendAfter: 0,
    suspendOnlyOnBattery: true,
};

const STATE = GLib.get_user_state_dir();
const SETTINGS_FILE = `${STATE}/ags/settings.json`;
const DEVICE_FILE = `${STATE}/hypr/device-settings.lua`;
const IDLE_FILE = `${STATE}/hypr/hypridle.conf`;
const IDLE_BASE = `${GLib.get_home_dir()}/.config/hypr/hypridle.conf`;

const TOUCHPAD_KEYS: Array<keyof Settings> = ["tapToClick", "naturalScroll", "disableWhileTyping", "swipe"];
const IDLE_KEYS: Array<keyof Settings> = ["dimAfter", "lockAfter", "screenOffAfter", "suspendAfter", "suspendOnlyOnBattery"];

function readText(path: string): string | null {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : null;
    } catch {
        return null;
    }
}

function writeText(path: string, text: string) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
}

export const BAR_SCALE_MIN = 0.6;
export const BAR_SCALE_MAX = 1.4;

export function clampBarScale(scale: number): number {
    if (!Number.isFinite(scale)) return 1;
    return Math.min(BAR_SCALE_MAX, Math.max(BAR_SCALE_MIN, Math.round(scale * 20) / 20));
}

function load(): Settings {
    const settings = { ...DEFAULTS };
    try {
        const saved = JSON.parse(readText(SETTINGS_FILE) ?? "{}");
        for (const key of Object.keys(DEFAULTS) as Array<keyof Settings>) {
            if (typeof saved[key] === typeof DEFAULTS[key]) (settings as any)[key] = saved[key];
        }
        if (!Array.isArray(settings.tiles)) settings.tiles = DEFAULTS.tiles;
        // tiles that are newer than the saved list show up once
        const known = saved.knownTiles ?? (saved.tiles ? DEFAULTS.tiles.slice(0, 10) : DEFAULTS.tiles);
        settings.tiles = [...settings.tiles, ...DEFAULTS.tiles.filter(tile => !known.includes(tile) && !settings.tiles.includes(tile))];
        // before the tiles could be picked, only Wi-Fi could be hidden
        if (saved.tiles === undefined && saved.showWifi === false) settings.tiles = DEFAULTS.tiles.filter(tile => tile !== "wifi");
    } catch (err) {
        print("settings: reading", SETTINGS_FILE, "failed:", err);
    }
    settings.barScale = clampBarScale(settings.barScale);
    return settings;
}

let current = load();
const listeners: Array<(settings: Settings, changed: Array<keyof Settings>) => void> = [];

export function getSettings(): Settings {
    return current;
}

// called with the keys that changed
export function onSettingsChanged(listener: (settings: Settings, changed: Array<keyof Settings>) => void) {
    listeners.push(listener);
}

export function updateSettings(patch: Partial<Settings>) {
    const changed = (Object.keys(patch) as Array<keyof Settings>).filter(key => patch[key] !== current[key]);
    if (changed.length === 0) return;
    current = { ...current, ...patch };
    writeText(SETTINGS_FILE, JSON.stringify({ ...current, knownTiles: DEFAULTS.tiles }, null, 2) + "\n");

    if (changed.some(key => TOUCHPAD_KEYS.includes(key))) applyTouchpad(changed.includes("swipe"));
    if (changed.some(key => IDLE_KEYS.includes(key))) applyIdle();
    for (const listener of listeners) listener(current, changed);
}

// ---- Hyprland: touchpad switches live, the swipe gesture needs a reload
function applyTouchpad(reload: boolean) {
    writeText(DEVICE_FILE, [
        "-- written by the settings window in the bar (ags/modules/Settings)",
        "return {",
        `    tap_to_click = ${current.tapToClick},`,
        `    natural_scroll = ${current.naturalScroll},`,
        `    disable_while_typing = ${current.disableWhileTyping},`,
        `    swipe = ${current.swipe},`,
        "}",
        "",
    ].join("\n"));
    const command = reload ? ["hyprctl", "reload"] : ["hyprctl", "eval", "apply_device_settings()"];
    execAsync(command).catch(err => print("settings: applying the touchpad settings failed:", err));
}

// ---- hypridle: the general block of the dotfiles' hypridle.conf plus listeners for the timeouts
function applyIdle() {
    const base = readText(IDLE_BASE) ?? "";
    const firstListener = base.search(/^listener\s*\{/m);
    const header = (firstListener >= 0 ? base.slice(0, firstListener) : base).trimEnd();

    const listeners: Array<string> = [];
    const listener = (timeout: number, lines: Array<string>) =>
        listeners.push(["listener {", `    timeout = ${timeout}`, ...lines.map(line => `    ${line}`), "}"].join("\n"));

    if (current.dimAfter > 0) {
        listener(current.dimAfter, ["on-timeout = ags request dim on", "on-resume = ags request dim off"]);
    }
    if (current.lockAfter > 0) {
        listener(current.lockAfter, ["on-timeout = loginctl lock-session"]);
    }
    const screenOff = current.screenOffAfter === SCREEN_OFF_WITH_LOCK
        ? (current.lockAfter > 0 ? current.lockAfter + 10 : 0)
        : current.screenOffAfter;
    if (screenOff > 0) {
        listener(screenOff, [
            "on-timeout = hyprctl dispatch 'hl.dsp.dpms({ action = \"disable\" })'",
            "on-resume = hyprctl dispatch 'hl.dsp.dpms({ action = \"enable\" })' && brightnessctl -r",
        ]);
    }
    if (current.suspendAfter > 0) {
        const script = "~/.config/hypr/scripts/idle-suspend.sh" + (current.suspendOnlyOnBattery ? " battery" : "");
        listener(current.suspendAfter, [`on-timeout = ${script}`]);
    }

    writeText(IDLE_FILE, [
        "# written by the settings window in the bar (ags/modules/Settings),",
        "# the general block comes from ~/.config/hypr/hypridle.conf",
        "",
        header,
        "",
        ...listeners.map(block => block + "\n"),
    ].join("\n"));
    execAsync(["systemctl", "--user", "restart", "hypridle"])
        .catch(err => print("settings: restarting hypridle failed:", err));
}
