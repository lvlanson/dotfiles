// Settings window: the gear in quick settings, or `ags request settings`.
// A list of pages on the left, the picked one on the right. Pages for hardware
// this machine doesn't have (battery, touchpad) are left out. Everything is
// stored per machine (store.ts) and takes effect right away.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import AstalBattery from "gi://AstalBattery?version=0.1";
import AstalHyprland from "gi://AstalHyprland";
import AstalPowerProfiles from "gi://AstalPowerProfiles";
import GLib from "gi://GLib?version=2.0";
import { mainMonitorName, setMainMonitor } from "../mainMonitor";
import { iconButton } from "../iconLabel";
import { hasGpu } from "../SystemMonitor/stats";
import { accentOfHue, hueOf, isColor } from "../theme";
import { TILE_NAMES } from "../QuickSettings/tiles";
import { focusedMonitor, Modal, showModal, toggleClass } from "../ui";
import IconLabel from "../iconLabel";
import { BAR_SCALE_MAX, BAR_SCALE_MIN, clampBarScale, getSettings, SCREEN_OFF_WITH_LOCK, Settings, updateSettings } from "./store";

type Choice<T> = { label: string, value: T };

const MIN = 60;
const IDLE_CHOICES = {
    dimAfter: [["Never", 0], ["30 s", 30], ["1 min", MIN], ["2 min", 2 * MIN], ["5 min", 5 * MIN]],
    lockAfter: [["Never", 0], ["2 min", 2 * MIN], ["5 min", 5 * MIN], ["10 min", 10 * MIN], ["30 min", 30 * MIN]],
    screenOffAfter: [["Never", 0], ["With lock", SCREEN_OFF_WITH_LOCK], ["10 min", 10 * MIN], ["30 min", 30 * MIN]],
    suspendAfter: [["Never", 0], ["10 min", 10 * MIN], ["15 min", 15 * MIN], ["30 min", 30 * MIN], ["1 h", 60 * MIN]],
} as const;

const PROFILE_LABELS: Record<string, string> = {
    "power-saver": "Power saver",
    "balanced": "Balanced",
    "performance": "Performance",
};

function hasBacklight(): boolean {
    try {
        const dir = GLib.Dir.open("/sys/class/backlight", 0);
        const any = dir.read_name() !== null;
        dir.close();
        return any;
    } catch {
        return false;
    }
}

// ---- building blocks
// A section is a title, a group of rows on one surface, and at most one line of
// small print below it. Every row reads the same way: what it is on the left
// (with a short description if it needs one), its control on the right. The wide
// controls all have CONTROL_WIDTH, so they share their left edge as well.
const CONTROL_WIDTH = 320;

interface Section { box: Gtk.Box, add: (row: Gtk.Widget) => void, footer: (text: string) => Gtk.Label }

function section(title: string): Section {
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    box.append(new Gtk.Label({ label: title, cssClasses: ["st-heading"], xalign: 0 }));
    const group = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["st-group"] });
    box.append(group);
    return {
        box,
        add: row => group.append(row),
        footer: text => {
            const label = new Gtk.Label({ label: text, cssClasses: ["st-footer"], xalign: 0, wrap: true, maxWidthChars: 1, hexpand: true });
            box.append(label);
            return label;
        },
    };
}

function settingRow(label: string, control: Gtk.Widget, description?: string): Gtk.Box {
    const row = new Gtk.Box({ spacing: 16, cssClasses: ["st-row"] });
    const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, hexpand: true, valign: Gtk.Align.CENTER });
    text.append(new Gtk.Label({ label, xalign: 0 }));
    if (description) {
        text.append(new Gtk.Label({ label: description, cssClasses: ["st-description"], xalign: 0, wrap: true, maxWidthChars: 1, hexpand: true }));
    }
    row.append(text);
    control.set_valign(Gtk.Align.CENTER);
    // its buttons expand inside it, but it keeps its own width
    control.set_hexpand(false);
    row.append(control);
    return row;
}

// the settings that are on or off
type SwitchKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

function switchRow(label: string, key: SwitchKey, description?: string): Gtk.Box {
    const toggle = new Gtk.Switch({ active: getSettings()[key] });
    toggle.connect("notify::active", () => updateSettings({ [key]: toggle.get_active() }));
    return settingRow(label, toggle, description);
}

// pick one: segments in a shared trough, the picked one lit up
function choiceRow<T>(label: string, choices: Array<Choice<T>>, active: T, onPick: (value: T) => void, description?: string): Gtk.Box {
    const group = new Gtk.Box({ cssClasses: ["st-choices"], homogeneous: true, widthRequest: CONTROL_WIDTH });
    const buttons = choices.map(choice => {
        const button = new Gtk.Button({ label: choice.label, cssClasses: ["st-choice"], hexpand: true });
        if (choice.value === active) button.add_css_class("st-choice-on");
        button.connect("clicked", () => {
            for (const other of buttons) other.remove_css_class("st-choice-on");
            button.add_css_class("st-choice-on");
            onPick(choice.value);
        });
        group.append(button);
        return button;
    });
    return settingRow(label, group, description);
}

// pick any: separate chips, each one a switch of its own
function chipsRow(label: string, switches: Array<Choice<SwitchKey>>): Gtk.Box {
    const group = new Gtk.Box({ spacing: 4, widthRequest: CONTROL_WIDTH });
    for (const { label: text, value: key } of switches) {
        const chip = new Gtk.ToggleButton({ label: text, active: getSettings()[key], cssClasses: ["st-chip"], hexpand: true });
        chip.connect("toggled", () => updateSettings({ [key]: chip.get_active() }));
        group.append(chip);
    }
    return settingRow(label, group);
}

function idleRow(label: string, key: keyof typeof IDLE_CHOICES, onPick?: (seconds: number) => void): Gtk.Box {
    const choices = IDLE_CHOICES[key].map(([text, value]) => ({ label: text, value: value as number }));
    return choiceRow(label, choices, getSettings()[key], value => {
        updateSettings({ [key]: value });
        onPick?.(value);
    });
}

// ---- sections
function barSection(): Gtk.Box {
    const { box, add } = section("Shown in the bar");
    add(barScaleRow());
    add(switchRow("Date next to the time", "clockDate"));
    add(switchRow("What is playing", "nowPlaying", "Click pauses, scrolling skips"));
    add(switchRow("Visualizer", "visualizer", "The sound's spectrum while something plays"));
    return box;
}

// the accent colour of the whole desktop (modules/theme.ts)
function accentSection(): Gtk.Box {
    const { box, add, footer } = section("Accent colour");
    const swatch = new Gtk.Box({ cssClasses: ["st-swatch"], valign: Gtk.Align.CENTER });
    const hex = new Gtk.Entry({ widthChars: 8, maxWidthChars: 8, maxLength: 7, cssClasses: ["st-hex"], valign: Gtk.Align.CENTER });
    const hue = new Gtk.Scale({ hexpand: true, valign: Gtk.Align.CENTER, drawValue: false, cssClasses: ["st-hue"] });
    hue.set_range(0, 0.999);
    hue.set_increments(0.01, 0.05);

    let updating = false;
    const show = () => {
        updating = true;
        if (!hex.has_focus) hex.set_text(getSettings().accentCustom);
        hue.set_value(hueOf(getSettings().accentCustom));
        updating = false;
    };
    show();
    const pick = new Gtk.Box({ spacing: 8, widthRequest: CONTROL_WIDTH });
    pick.append(swatch);
    pick.append(hue);
    pick.append(hex);
    const pickRow = settingRow("Your colour", pick, "Slide, or type a code like #b7f3ff");
    const sync = () => pickRow.set_sensitive(getSettings().accentMode === "custom");
    sync();

    add(choiceRow<Settings["accentMode"]>("Colour", [
        { label: "Ice blue", value: "ice" },
        { label: "Your own", value: "custom" },
        { label: "Wallpaper", value: "wallpaper" },
    ], getSettings().accentMode, accentMode => {
        updateSettings({ accentMode });
        sync();
    }));
    add(pickRow);
    hue.connect("value-changed", () => {
        if (updating) return;
        const accentCustom = accentOfHue(hue.get_value());
        updateSettings({ accentCustom });
        hex.set_text(accentCustom);
    });
    hex.connect("changed", () => {
        if (updating || !hex.has_focus || !isColor(hex.get_text())) return;
        const text = hex.get_text().trim().toLowerCase();
        updateSettings({ accentCustom: text.startsWith("#") ? text : `#${text}` });
        show();
    });
    footer("Used by the whole desktop: windows, lock screen, launcher, screenshots, terminal. Files and Tauon take it when they start.");
    return box;
}

function glowSection(): Gtk.Box {
    const { box, add, footer } = section("Glow of the bar and the windows");
    const texts: Record<Settings["glow"], string> = {
        full: "Every island glows evenly, like the active window.",
        active: "Only what you point at or have open glows, like the active window among the others.",
        neon: "A thin bright line with a soft light around it.",
        under: "Light from below, as if the bar floats over it.",
        off: "No glow, a soft shadow instead.",
    };
    add(choiceRow<Settings["glow"]>("Style", [
        { label: "Full", value: "full" },
        { label: "Active", value: "active" },
        { label: "Neon", value: "neon" },
        { label: "Under", value: "under" },
        { label: "Off", value: "off" },
    ], getSettings().glow, glow => {
        updateSettings({ glow });
        text.set_label(texts[glow]);
    }));
    const text = footer(texts[getSettings().glow]);
    return box;
}

function tilesSection(): Gtk.Box {
    const { box, add, footer } = section("Tiles");
    const row = (id: string) => {
        const toggle = new Gtk.Switch({ active: getSettings().tiles.includes(id) });
        toggle.connect("notify::active", () => {
            const others = getSettings().tiles.filter(tile => tile !== id);
            updateSettings({ tiles: toggle.get_active() ? [...others, id] : others });
        });
        return settingRow(TILE_NAMES[id], toggle);
    };
    for (const id of Object.keys(TILE_NAMES)) add(row(id));
    footer("To sort them, use the pencil in quick settings and drag.");
    return box;
}

// a time of day in steps of 15 minutes
function timeRow(label: string, key: "nightFrom" | "nightUntil"): Gtk.Box {
    const control = new Gtk.Box({ spacing: 8 });
    const value = new Gtk.Label({ widthChars: 6, cssClasses: ["st-time"] });
    const show = () => {
        const minutes = getSettings()[key];
        value.set_label(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
    };
    const button = (icon: string, step: number, tooltipText: string) => {
        const widget = iconButton(icon, { cssClasses: ["qs-back"], tooltipText, valign: Gtk.Align.CENTER });
        widget.connect("clicked", () => {
            updateSettings({ [key]: (getSettings()[key] + step + 1440) % 1440 });
            show();
        });
        return widget;
    };
    control.append(button("\u{F0374}", -15, "Earlier"));
    control.append(value);
    control.append(button("\u{F0415}", 15, "Later"));
    show();
    return settingRow(label, control);
}

function nightSection(): Gtk.Box {
    const { box, add } = section("Night light");
    const scale = new Gtk.Scale({ widthRequest: CONTROL_WIDTH, drawValue: false, cssClasses: ["qs-scale"] });
    // fewer kelvin are warmer, the slider counts the other way round
    const turn = (value: number) => 8000 - value;
    scale.set_range(turn(5500), turn(2500));
    scale.set_increments(100, 500);
    scale.set_value(turn(getSettings().nightTemperature));
    scale.connect("value-changed", () => updateSettings({ nightTemperature: Math.round(turn(scale.get_value()) / 100) * 100 }));
    add(settingRow("Warmth", scale, "Further right is warmer"));
    const times = [timeRow("On at", "nightFrom"), timeRow("Off at", "nightUntil")];
    const auto = new Gtk.Switch({ active: getSettings().nightAuto });
    const sync = () => times.forEach(row => row.set_sensitive(auto.get_active()));
    auto.connect("notify::active", () => {
        updateSettings({ nightAuto: auto.get_active() });
        sync();
    });
    sync();
    add(settingRow("On and off by the clock", auto));
    times.forEach(add);
    return box;
}

function notificationSection(): Gtk.Box {
    const { box, add, footer } = section("They go away after");
    const row = (label: string, key: "popupTime" | "notificationTime", choices: Array<Choice<number>>, description: string) =>
        add(choiceRow(label, choices, getSettings()[key], value => updateSettings({ [key]: value }), description));
    row("On the screen", "popupTime", [
        { label: "3 s", value: 3 },
        { label: "6 s", value: 6 },
        { label: "10 s", value: 10 },
        { label: "20 s", value: 20 },
        { label: "Never", value: 0 },
    ], "Waits while you point at it");
    row("In the list", "notificationTime", [
        { label: "1 h", value: 60 * MIN },
        { label: "1 day", value: 24 * 60 * MIN },
        { label: "1 week", value: 7 * 24 * 60 * MIN },
        { label: "Never", value: 0 },
    ], "Behind the bell in the bar");
    footer("Critical ones always stay until you close them.");
    return box;
}

// size of the bar, applied while dragging (modules/barScale.ts)
function barScaleRow(): Gtk.Box {
    const control = new Gtk.Box({ spacing: 8, widthRequest: CONTROL_WIDTH });
    const scale = new Gtk.Scale({ hexpand: true, valign: Gtk.Align.CENTER, drawValue: false, cssClasses: ["qs-scale"] });
    scale.set_range(BAR_SCALE_MIN, BAR_SCALE_MAX);
    scale.set_increments(0.05, 0.1);
    scale.set_value(getSettings().barScale);
    const value = new Gtk.Label({ widthChars: 5, xalign: 1, cssClasses: ["st-value"] });
    const reset = iconButton("\u{F0450}", { cssClasses: ["qs-back"], tooltipText: "Original size", valign: Gtk.Align.CENTER });
    const show = () => {
        value.set_label(`${Math.round(getSettings().barScale * 100)}%`);
        reset.set_sensitive(getSettings().barScale !== 1);
    };
    show();
    scale.connect("value-changed", () => {
        updateSettings({ barScale: clampBarScale(scale.get_value()) });
        show();
    });
    reset.connect("clicked", () => scale.set_value(1));
    control.append(scale);
    control.append(value);
    control.append(reset);
    return settingRow("Size", control);
}

function monitorSection(): Gtk.Box {
    const { box, add, footer } = section("System monitor");
    const items: Array<Choice<SwitchKey>> = [
        { label: "CPU", value: "monitorCpu" },
        { label: "Memory", value: "monitorMemory" },
        { label: "Temp", value: "monitorTemp" },
        { label: "Power", value: "monitorPower" },
        { label: "Network", value: "monitorNetwork" },
    ];
    if (hasGpu) items.splice(2, 0, { label: "GPU", value: "monitorGpu" });
    add(chipsRow("Show", items));
    add(chipsRow("Display as", [
        { label: "Graph", value: "monitorGraphs" },
        { label: "Number", value: "monitorNumbers" },
    ]));
    footer("With everything off, only an icon is left. Anything hot or nearly full still shows up.");
    return box;
}

function batterySection(): Gtk.Box {
    const { box, add } = section("Battery");
    const modes: Array<Choice<Settings["battery"]>> = [
        { label: "Auto", value: "auto" },
        { label: "Always", value: "always" },
        { label: "Never", value: "never" },
    ];
    const percentage = switchRow("Percentage", "batteryPercent");
    percentage.set_sensitive(getSettings().battery !== "never");
    add(choiceRow("Show in bar", modes, getSettings().battery, battery => {
        updateSettings({ battery });
        percentage.set_sensitive(battery !== "never");
    }, "Auto: if there is one"));
    add(percentage);
    add(switchRow("Low battery warning", "lowBatteryWarning"));
    return box;
}

function powerSection(): Gtk.Box {
    const { box, add, footer } = section("Performance");
    const daemon = AstalPowerProfiles.get_default();
    const profiles = daemon.get_profiles().map(profile => profile.profile);
    if (profiles.length > 0) {
        const choices = profiles.map(profile => ({ label: PROFILE_LABELS[profile] ?? profile, value: profile }));
        add(choiceRow("Power profile", choices, daemon.get_active_profile(), profile => daemon.set_active_profile(profile)));
    } else {
        footer("No power profiles: power-profiles-daemon isn't running.");
    }
    add(switchRow("Game mode with Steam games", "gameAuto", "Performance, no popups, screens stay awake"));

    return box;
}

// null: nothing to set here (one monitor, no backlight)
function displaySection(): Gtk.Box | null {
    const { box, add } = section("Monitors");
    let any = false;
    if (hasBacklight()) {
        const scale = new Gtk.Scale({ widthRequest: CONTROL_WIDTH, drawValue: false, cssClasses: ["qs-scale"] });
        scale.set_range(1, 100);
        execAsync(["brightnessctl", "-m", "-c", "backlight"])
            .then(out => scale.set_value(parseInt(out.split(",")[3]) || 50))
            .catch(() => scale.set_value(50));
        scale.connect("value-changed", () => {
            execAsync(["brightnessctl", "-q", "-c", "backlight", "set", `${Math.round(scale.get_value())}%`]).catch(() => {});
        });
        add(settingRow("Brightness", scale));
        any = true;
    }

    const monitors = AstalHyprland.get_default().get_monitors().sort((a, b) => a.get_x() - b.get_x());
    if (monitors.length > 1) {
        const choices = monitors.map(monitor => ({ label: monitor.get_model() || monitor.get_name(), value: monitor.get_name() }));
        const row = choiceRow("Main monitor", choices, mainMonitorName(), name => setMainMonitor(name), "Bar and notifications");
        row.set_tooltip_text("Remembered by the monitor itself, not the port it is plugged into");
        add(row);
        any = true;
    }
    return any ? box : null;
}

function idleSection(): Gtk.Box {
    const { box, add, footer } = section("When idle");
    const onlyOnBattery = switchRow("Suspend only on battery", "suspendOnlyOnBattery");
    onlyOnBattery.set_sensitive(getSettings().suspendAfter > 0);
    add(idleRow("Dim screens", "dimAfter"));
    add(idleRow("Lock", "lockAfter"));
    add(idleRow("Screens off", "screenOffAfter"));
    add(idleRow("Suspend", "suspendAfter", seconds => onlyOnBattery.set_sensitive(seconds > 0)));
    add(onlyOnBattery);
    footer("Closing a laptop's lid always locks and suspends it.");
    return box;
}

function touchpadSection(): Gtk.Box {
    const { box, add } = section("Touchpad");
    add(switchRow("Tap to click", "tapToClick"));
    add(switchRow("Natural scrolling", "naturalScroll"));
    add(switchRow("Ignore while typing", "disableWhileTyping"));
    add(switchRow("Three-finger swipe", "swipe", "Switches between workspaces"));
    return box;
}

async function hasTouchpad(): Promise<boolean> {
    try {
        const mice: Array<{ name: string }> = JSON.parse(await execAsync(["hyprctl", "devices", "-j"])).mice ?? [];
        return mice.some(mouse => /touchpad|trackpad/i.test(mouse.name));
    } catch {
        return false;
    }
}

// ---- window
let open: Modal | null = null;
// the page shown last, until the bar restarts
let lastPage = "look";

export function toggleSettings(page?: string) {
    if (open) {
        open.close();
        return;
    }
    if (page) lastPage = page;

    const card = new Gtk.Box({ cssClasses: ["auth-card", "st-card"] });
    const nav = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, cssClasses: ["st-nav"], widthRequest: 190 });
    nav.append(new Gtk.Label({ label: "Settings", cssClasses: ["qs-title", "st-nav-title"], xalign: 0 }));
    card.append(nav);

    const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, cssClasses: ["st-content"], widthRequest: 600 });
    const header = new Gtk.Box({ spacing: 8 });
    const title = new Gtk.Label({ cssClasses: ["qs-title"], xalign: 0, hexpand: true });
    header.append(title);
    const closeButton = iconButton("\u{F0156}", { cssClasses: ["qs-power"], tooltipText: "Close (Escape)", valign: Gtk.Align.CENTER });
    header.append(closeButton);
    content.append(header);
    const stack = new Gtk.Stack({ transitionType: Gtk.StackTransitionType.CROSSFADE, transitionDuration: 100, vhomogeneous: false });
    // always the same height, so the list doesn't jump; scrolls if a page needs more
    const height = Math.min(600, Math.max(300, (focusedMonitor()?.get_geometry().height ?? 1080) - 180));
    const scroll = new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER, minContentHeight: height, maxContentHeight: height, cssClasses: ["qs-scroll"],
    });
    scroll.set_child(stack);
    content.append(scroll);
    card.append(content);

    const buttons = new Map<string, Gtk.Button>();
    const names = new Map<string, string>();
    const showPage = (id: string) => {
        lastPage = id;
        stack.set_visible_child_name(id);
        title.set_label(names.get(id)!);
        scroll.get_vadjustment().set_value(0);
        for (const [other, button] of buttons) toggleClass(button, "st-nav-on", other === id);
    };
    const addPage = (id: string, icon: string, name: string, ...sections: Array<Gtk.Box | null>) => {
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START });
        for (const child of sections) if (child) box.append(child);
        stack.add_named(box, id);
        names.set(id, name);
        const label = new Gtk.Box({ spacing: 12 });
        label.append(new IconLabel(icon, { widthRequest: 20, cssClasses: ["qs-row-icon"] }));
        label.append(new Gtk.Label({ label: name, xalign: 0, hexpand: true }));
        const button = new Gtk.Button({ child: label, cssClasses: ["st-nav-item"] });
        button.connect("clicked", () => showPage(id));
        buttons.set(id, button);
        nav.append(button);
    };
    addPage("look", "\u{F03D8}", "Look", accentSection(), glowSection());
    addPage("bar", "\u{F035C}", "Bar", barSection(), monitorSection());
    addPage("quick", "\u{F1A8A}", "Quick settings", tilesSection());
    addPage("notifications", "\u{F009A}", "Notifications", notificationSection());
    addPage("display", "\u{F0379}", "Display", displaySection(), nightSection());
    addPage("power", "\u{F0425}", "Power and idle", powerSection(), idleSection());
    if (AstalBattery.get_default().get_is_battery()) addPage("battery", "\u{F0079}", "Battery", batterySection());
    showPage(buttons.has(lastPage) ? lastPage : "look");

    const modal = showModal("settings", card, { onClose: () => { open = null; } });
    open = modal;
    closeButton.connect("clicked", modal.close);
    hasTouchpad().then(found => {
        if (found && open === modal) addPage("touchpad", "\u{F0FFD}", "Touchpad", touchpadSection());
    });
}
