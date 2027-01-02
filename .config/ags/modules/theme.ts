// The accent colour and the glow, for the whole desktop. Both are picked in
// the settings window (Look) and kept in the settings. The stylesheets only
// say var(--accent); this file fills it in and passes the colour on to
//   Hyprland      window glow in the same style, overview (hypr/modules/accent.lua)
//   hyprlock      lock screen, read when it locks
//   WezTerm       cursor and selection (.wezterm.lua watches the accent file)
//   HyprCapture   screenshot toolbar, read when it opens
//   walker        app launcher, restarted because it reads its theme only then
//   GNOME apps    Files, ...: read when they start (~/.config/gtk-4.0/gtk.css)
//   Tauon         music player, read when Tauon starts
// Everything lands in ~/.local/state/hypr, outside the dotfiles: HyprCapture's
// palette.ini and walker's style.css are links to the files written there from
// the *.template next to them.
// The accent is ice blue, a colour of your own, or taken from the wallpaper.
import { Gdk, Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import { timeout, Timer } from "ags/time";
import GdkPixbuf from "gi://GdkPixbuf?version=2.0";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import { getSettings, onSettingsChanged } from "./Settings/store";

export const ICE_BLUE = "#b7f3ff";

const HOME = GLib.get_home_dir();
const CONFIG = GLib.get_user_config_dir();
const STATE = `${GLib.get_user_state_dir()}/hypr`;
// "b7f3ff", and the glow style on the second line
const ACCENT_FILE = `${STATE}/accent`;
const LOCK_FILE = `${STATE}/hyprlock-accent.conf`;
const WAYPAPER = `${CONFIG}/waypaper/config.ini`;
// [template, what it becomes, the link the app reads]
const PALETTE = [`${CONFIG}/hyprcapture/palette.template.ini`, `${STATE}/hyprcapture-palette.ini`, `${CONFIG}/hyprcapture/palette.ini`];
const WALKER = [`${CONFIG}/walker/themes/base/style.template.css`, `${STATE}/walker-style.css`, `${CONFIG}/walker/themes/base/style.css`];
const GTK4 = `${CONFIG}/gtk-4.0/gtk.css`;
const TAUON = `${HOME}/.var/app/com.github.taiko2k.tauonmb/data/TauonMusicBox/theme/Hyprland.ttheme`;

type RGB = [number, number, number];

// ---- colours
function parse(hex: string): RGB | null {
    const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
    return match ? [1, 2, 3].map(i => parseInt(match[i], 16)) as RGB : null;
}

function toHex(rgb: RGB): string {
    return "#" + rgb.map(part => Math.round(part).toString(16).padStart(2, "0")).join("");
}

export function isColor(text: string): boolean {
    return parse(text) !== null;
}

// a light, clear colour of this hue (0..1), as bright as the ice blue
export function accentOfHue(hue: number): string {
    const [r, g, b] = Gtk.hsv_to_rgb(hue, 0.3, 1);
    return toHex([r * 255, g * 255, b * 255]);
}

export function hueOf(hex: string): number {
    const [r, g, b] = parse(hex) ?? [0, 0, 0];
    return Gtk.rgb_to_hsv(r / 255, g / 255, b / 255)[0];
}

function mix(a: RGB, b: RGB, share: number): RGB {
    return a.map((part, i) => part + (b[i] - part) * share) as RGB;
}

// text on the accent: dark, or white on a dark colour of your own
function textOn([r, g, b]: RGB): RGB {
    return (r * 299 + g * 587 + b * 114) / 1000 > 120 ? [15, 26, 32] : [255, 255, 255];
}

// ---- the wallpaper's colour
function wallpaper(): string | null {
    try {
        const text = new TextDecoder().decode(GLib.file_get_contents(WAYPAPER)[1]);
        const path = /^wallpaper\s*=\s*(.+)$/m.exec(text)?.[1].trim();
        return path ? path.replace(/^~/, HOME) : null;
    } catch {
        return null;
    }
}

// this hue as strong as in the picture (0..1), but light enough to be read on
// the dark panels and to carry dark text
function readable(hue: number, strength: number): string {
    let color: RGB = [255, 255, 255];
    for (let saturation = Math.min(0.55, strength * 0.65); saturation > 0.1; saturation -= 0.03) {
        color = Gtk.hsv_to_rgb(hue, saturation, 1).map(part => part * 255) as RGB;
        if (contrast(color, [45, 45, 55]) >= 5.5) break;
    }
    return toHex(color);
}

function contrast(a: RGB, b: RGB): number {
    const light = (color: RGB) => {
        const [r, g, b] = color.map(part => part / 255).map(part => part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    };
    const [one, two] = [light(a), light(b)];
    return Math.max(one, two) / Math.min(one, two);
}

// warnings are red, or amber next to a reddish accent: they must not look the same
function warningFor(hex: string): string {
    const [r, g, b] = parse(hex)!.map(part => part / 255);
    const [hue, saturation] = Gtk.rgb_to_hsv(r, g, b);
    // red is at 0.01 of the colour circle, amber at 0.11: whichever is further away
    const away = (from: number) => Math.min(Math.abs(hue - from), 1 - Math.abs(hue - from));
    return saturation > 0.12 && away(0.01) < away(0.11) ? "#ffc857" : "#ff6b5e";
}

// the hue that covers the most of the picture, colourful and bright parts count more
function wallpaperAccent(): string | null {
    const path = wallpaper();
    if (!path) return null;
    try {
        const picture = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 96, 96, true)!;
        const pixels = picture.get_pixels();
        const [channels, stride] = [picture.get_n_channels(), picture.get_rowstride()];
        const weights = new Array<number>(24).fill(0);
        const strengths = new Array<number>(24).fill(0);
        for (let y = 0; y < picture.get_height(); y++) {
            for (let x = 0; x < picture.get_width(); x++) {
                const at = y * stride + x * channels;
                const [h, s, v] = Gtk.rgb_to_hsv(pixels[at] / 255, pixels[at + 1] / 255, pixels[at + 2] / 255);
                if (s <= 0.35 || v <= 0.25) continue;
                const bin = Math.floor(h * 24) % 24;
                weights[bin] += s * v;
                strengths[bin] += s * s * v;
            }
        }
        const most = Math.max(...weights);
        // a grey picture has no colour to take
        if (most <= 0) return null;
        const bin = weights.indexOf(most);
        return readable((bin + 0.5) / 24, strengths[bin] / most);
    } catch (err) {
        print("theme: reading the wallpaper failed:", err);
        return null;
    }
}

// ---- the glow. "full" is the one in the stylesheets
export type GlowStyle = "full" | "active" | "neon" | "under" | "off";

const ISLANDS = [".centerbox>box>*:not(revealer)", ".visualizer-revealer>box.visualizer"];
const CARDS = ["popover.island-popover>contents", "popover.tray-popover>contents", ".auth-card", ".kb-card", ".nt-popup", ".osd-pill"];

function glowCss(style: GlowStyle): string {
    const size = (px: number) => `calc(${px}px * var(--bar-scale))`;
    const accent = (share: number) => `color-mix(in srgb, var(--accent) ${share}%, transparent)`;
    const islands = (shadow: string, state = "") => `${ISLANDS.map(selector => selector + state).join(", ")} { box-shadow: ${shadow}; }\n`;
    const cards = (shadow: string) => `${CARDS.join(", ")} { box-shadow: ${shadow}; }\n`;
    const full = `0 0 ${size(5)} ${size(2)} var(--accent)`;
    const lit = islands(full, ":hover") + islands(full, ".island-open") + islands(full, ".island-active");
    const warn = islands(`0 0 ${size(5)} ${size(2)} var(--warning)`, ".island-warn");
    switch (style) {
        // like the windows: what you use glows, the rest has a faint edge
        case "active":
            return islands(`0 0 0 1px ${accent(28)}`) + lit + warn;
        // a thin bright tube with light around it
        case "neon":
            return islands(`0 0 0 1px var(--accent), 0 0 ${size(7)} ${size(1)} ${accent(45)}`) + lit
                + cards(`0 0 0 1px var(--accent), 0 0 18px 2px ${accent(38)}`) + warn;
        // light from below
        case "under":
            return islands(`0 ${size(2)} ${size(4)} 0 var(--accent)`) + lit
                + cards(`0 0 0 1px ${accent(25)}, 0 4px 12px 0 ${accent(70)}`) + warn;
        case "off":
            return islands("0 1px 3px rgba(0, 0, 0, 0.4)") + cards("0 0 0 1px rgba(255, 255, 255, 0.1), 0 4px 16px rgba(0, 0, 0, 0.5)") + warn;
        default:
            return warn;
    }
}

// ---- passing it on
const provider = new Gtk.CssProvider();
let current = ICE_BLUE;
const listeners: Array<() => void> = [];

export function accent(): string {
    return current;
}

// for what is drawn by hand instead of styled
export function accentRgb(): RGB {
    return parse(current)!;
}

// text on the accent
export function onAccentRgb(): RGB {
    return textOn(accentRgb());
}

export function onAccentChanged(listener: () => void) {
    listeners.push(listener);
}

function read(path: string): string | null {
    try {
        return new TextDecoder().decode(GLib.file_get_contents(path)[1]);
    } catch {
        return null;
    }
}

// true: it wasn't like that before
function write(path: string, text: string): boolean {
    if (read(path) === text) return false;
    GLib.file_set_contents(path, text);
    return true;
}

// what boxes outside the bar get as their glow: the launcher
function plainGlow(style: GlowStyle): string {
    switch (style) {
        case "neon": return `0 0 0 1px ${current}, 0 0 12px 1px alpha(${current}, 0.38)`;
        case "under": return `0 0 0 1px alpha(${current}, 0.25), 0 4px 10px 0 alpha(${current}, 0.7)`;
        case "off": return "0 0 0 1px rgba(255, 255, 255, 0.1), 0 4px 12px rgba(0, 0, 0, 0.5)";
        default: return `0 0 5px 2px ${current}`;
    }
}

function passOn() {
    const { glow } = getSettings();
    const rgb = parse(current)!;
    const list = (color: RGB) => color.map(Math.round).join(",");
    const light = mix(rgb, [255, 255, 255], 0.5);
    const onAccent = toHex(textOn(rgb));
    const bare = current.slice(1);
    GLib.mkdir_with_parents(STATE, 0o755);
    const before = parse(read(ACCENT_FILE)?.split("\n")[0] ?? "") ?? parse(ICE_BLUE)!;
    if (write(ACCENT_FILE, `${bare}\n${glow}\n`)) {
        execAsync(["hyprctl", "eval", `apply_accent("${bare}", "${glow}")`]).catch(err => print("theme: telling Hyprland failed:", err));
    }
    write(LOCK_FILE, `# written by the bar (ags/modules/theme.ts)\n$accent = rgb(${bare})\n$warning = rgb(${warningFor(current).slice(1)})\n`);

    const fill = (text: string) => text
        .replaceAll("{{accent}}", current)
        .replaceAll("{{accent-light}}", toHex(light))
        .replaceAll("{{on-accent}}", onAccent)
        .replaceAll("{{glow}}", plainGlow(glow));
    for (const [template, target, link] of [PALETTE, WALKER]) {
        const text = read(template);
        if (text === null) continue;
        const changed = write(target, fill(text));
        // something may have replaced the link
        execAsync(["bash", "-c", '[ "$1" -ef "$2" ] || ln -sfr -- "$2" "$1"', "link", link, target]).catch(err => print("theme: linking failed:", err));
        if (!changed || target !== WALKER[1]) continue;
        // it runs as a service in the background and has no reload
        execAsync(["bash", "-c", "pkill -x walker && sleep 0.3 && hyprctl dispatch \"hl.dsp.exec_cmd('walker --gapplication-service')\""]).catch(() => {});
    }

    // GNOME apps: our block in the user's own gtk.css, the rest stays as it is
    const [open, close] = ["/* >>> accent of the bar >>> (written by ags/modules/theme.ts) */", "/* <<< accent of the bar <<< */"];
    const css = read(GTK4) ?? "";
    const block = `${open}\n:root {\n  --accent-bg-color: ${current};\n  --accent-fg-color: ${onAccent};\n  --accent-color: ${current};\n}\n${close}`;
    const [from, to] = [css.indexOf(open), css.indexOf(close)];
    GLib.mkdir_with_parents(GLib.path_get_dirname(GTK4), 0o755);
    write(GTK4, from >= 0 && to > from
        ? css.slice(0, from) + block + css.slice(to + close.length)
        : `${css.trimEnd()}${css.trim() ? "\n\n" : ""}${block}\n`);

    const tauon = read(TAUON);
    if (tauon !== null) {
        write(TAUON, tauon
            .replaceAll(list(before), list(rgb))
            .replaceAll(list(mix(before, [255, 255, 255], 0.5)), list(light))
            // the lighter shade the theme came with
            .replaceAll("220,248,255", list(light)));
    }
}

function wanted(): string {
    const { accentMode, accentCustom } = getSettings();
    if (accentMode === "custom" && isColor(accentCustom)) return toHex(parse(accentCustom)!);
    if (accentMode === "wallpaper") return wallpaperAccent() ?? ICE_BLUE;
    return ICE_BLUE;
}

function loadCss() {
    provider.load_from_string(`window { --accent: ${current}; --on-accent: ${toHex(textOn(parse(current)!))}; --warning: ${warningFor(current)}; }\n${glowCss(getSettings().glow)}`);
}

let pending: Timer | undefined;
let telling = true;

function sync() {
    current = wanted();
    loadCss();
    for (const listener of listeners) listener();
    if (!telling) return;
    // the other programs once the colour has settled, not for every step of a slider
    pending?.cancel();
    pending = timeout(400, () => {
        pending = undefined;
        passOn();
    });
}

let monitor: Gio.FileMonitor | null = null;

// passOnToApps false: only this instance (tests)
export function startTheme(passOnToApps = true) {
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default()!, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1);
    telling = passOnToApps;
    sync();
    onSettingsChanged((_settings, changed) => {
        if (changed.some(key => ["accentMode", "accentCustom", "glow"].includes(key))) sync();
    });
    // waypaper writes the picture it sets into its config
    monitor = Gio.File.new_for_path(WAYPAPER).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
    monitor.connect("changed", () => {
        if (getSettings().accentMode === "wallpaper") timeout(300, sync);
    });
}
