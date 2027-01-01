// Settings window: the gear in quick settings, or `ags request settings`.
// The bar and its islands on the left with power and display, idle timeouts and
// the touchpad on the right. Everything is stored per machine
// (store.ts) and takes effect right away.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import AstalPowerProfiles from "gi://AstalPowerProfiles";
import GLib from "gi://GLib?version=2.0";
import { mainMonitorName, setMainMonitor } from "../mainMonitor";
import { iconButton } from "../iconLabel";
import { hasGpu } from "../SystemMonitor/stats";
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

function focusedMonitor(): Gdk.Monitor | undefined {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0];
}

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
    const group = new Gtk.Box({ spacing: 6, widthRequest: CONTROL_WIDTH });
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
    const { box, add } = section("Bar");
    add(barScaleRow());
    add(switchRow("Wi-Fi", "showWifi", "In quick settings"));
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
    const { box, add, footer } = section("Power & display");
    const daemon = AstalPowerProfiles.get_default();
    const profiles = daemon.get_profiles().map(profile => profile.profile);
    if (profiles.length > 0) {
        const choices = profiles.map(profile => ({ label: PROFILE_LABELS[profile] ?? profile, value: profile }));
        add(choiceRow("Power profile", choices, daemon.get_active_profile(), profile => daemon.set_active_profile(profile)));
    } else {
        footer("No power profiles: power-profiles-daemon isn't running.");
    }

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
    }

    const monitors = AstalHyprland.get_default().get_monitors().sort((a, b) => a.get_x() - b.get_x());
    if (monitors.length > 1) {
        const choices = monitors.map(monitor => ({ label: monitor.get_model() || monitor.get_name(), value: monitor.get_name() }));
        const row = choiceRow("Main monitor", choices, mainMonitorName(), name => setMainMonitor(name), "Bar and notifications");
        row.set_tooltip_text("Remembered by the monitor itself, not the port it is plugged into");
        add(row);
    }
    return box;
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
    const { box, add, footer } = section("Touchpad");
    add(switchRow("Tap to click", "tapToClick"));
    add(switchRow("Natural scrolling", "naturalScroll"));
    add(switchRow("Ignore while typing", "disableWhileTyping"));
    add(switchRow("Three-finger swipe", "swipe", "Switches between workspaces"));
    const missing = footer("No touchpad found. These apply once one is connected.");
    missing.set_visible(false);
    execAsync(["hyprctl", "devices", "-j"]).then(out => {
        const mice: Array<{ name: string }> = JSON.parse(out).mice ?? [];
        missing.set_visible(!mice.some(mouse => /touchpad|trackpad/i.test(mouse.name)));
    }).catch(() => {});
    return box;
}

// ---- window
let open: Astal.Window | null = null;

export function toggleSettings() {
    if (open) {
        open.destroy();
        open = null;
        return;
    }

    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 20,
        cssClasses: ["auth-card", "st-card"],
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    const header = new Gtk.Box({ spacing: 10 });
    header.append(new Gtk.Label({ label: "\u{F0493}", cssClasses: ["auth-icon"] }));
    header.append(new Gtk.Label({ label: "Settings", cssClasses: ["st-title"], xalign: 0, hexpand: true }));
    const closeButton = iconButton("\u{F0156}", { cssClasses: ["qs-power"], tooltipText: "Close (Escape)" });
    header.append(closeButton);
    card.append(header);

    // left: what the shell looks like, right: how the machine behaves
    const column = (...sections: Gtk.Box[]) => {
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 26, widthRequest: 520 });
        for (const child of sections) box.append(child);
        return box;
    };
    const columns = new Gtk.Box({ spacing: 32 });
    columns.append(column(barSection(), monitorSection(), batterySection(), powerSection()));
    columns.append(column(idleSection(), touchpadSection()));
    // scrolls on a screen that is too low for it
    const monitor = focusedMonitor();
    const scroll = new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalHeight: true,
        propagateNaturalWidth: true,
        maxContentHeight: Math.max(300, (monitor?.get_geometry().height ?? 1080) - 180),
    });
    scroll.set_child(columns);
    card.append(scroll);

    const backdrop = new Gtk.Box({ cssClasses: ["auth-backdrop"], hexpand: true, vexpand: true });
    card.set_hexpand(true);
    backdrop.append(card);

    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
    const window = new Astal.Window({
        name: "settings",
        namespace: "settings",
        layer: Astal.Layer.OVERLAY,
        exclusivity: Astal.Exclusivity.IGNORE,
        keymode: Astal.Keymode.EXCLUSIVE,
        anchor: TOP | BOTTOM | LEFT | RIGHT,
        gdkmonitor: monitor,
        application: app,
    });
    window.set_child(backdrop);
    open = window;

    const close = () => {
        if (open === window) open = null;
        window.destroy();
    };
    closeButton.connect("clicked", close);

    // Escape, or a click next to the card
    const keys = new Gtk.EventControllerKey();
    keys.connect("key-pressed", (_c, keyval) => {
        if (keyval !== Gdk.KEY_Escape) return false;
        close();
        return true;
    });
    window.add_controller(keys);
    const outside = new Gtk.GestureClick();
    outside.connect("pressed", (_g, _n, x, y) => {
        if (backdrop.pick(x, y, Gtk.PickFlags.DEFAULT) === backdrop) close();
    });
    backdrop.add_controller(outside);

    window.present();
}
