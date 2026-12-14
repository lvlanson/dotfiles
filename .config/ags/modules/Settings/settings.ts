// Settings window: the gear in quick settings, or `ags request settings`.
// Mostly for laptops: battery in the bar, Wi-Fi in quick settings, power profile, brightness, touchpad,
// idle timeouts, and the main monitor. Everything is stored per machine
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
function section(title: string): Gtk.Box {
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, cssClasses: ["st-section"] });
    box.append(new Gtk.Label({ label: title, cssClasses: ["qs-section"], xalign: 0 }));
    return box;
}

function note(text: string): Gtk.Label {
    return new Gtk.Label({ label: text, cssClasses: ["st-note"], xalign: 0, wrap: true, maxWidthChars: 44 });
}

function switchRow(label: string, active: boolean, onChange: (active: boolean) => void): Gtk.Box {
    const row = new Gtk.Box({ spacing: 12, cssClasses: ["st-row"] });
    row.append(new Gtk.Label({ label, xalign: 0, hexpand: true }));
    const toggle = new Gtk.Switch({ active, valign: Gtk.Align.CENTER });
    toggle.connect("notify::active", () => onChange(toggle.get_active()));
    row.append(toggle);
    return row;
}

function settingSwitch(label: string, key: keyof Settings): Gtk.Box {
    return switchRow(label, getSettings()[key] as boolean, active => updateSettings({ [key]: active }));
}

// a row of buttons, one of them lit up
function choiceRow<T>(label: string | null, choices: Array<Choice<T>>, active: T, onPick: (value: T) => void): Gtk.Box {
    const row = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["st-row"] });
    if (label) row.append(new Gtk.Label({ label, xalign: 0 }));
    const group = new Gtk.Box({ cssClasses: ["st-choices"], homogeneous: true });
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
    row.append(group);
    return row;
}

function settingChoice(label: string, key: keyof typeof IDLE_CHOICES): Gtk.Box {
    const choices = IDLE_CHOICES[key].map(([text, value]) => ({ label: text, value: value as number }));
    return choiceRow(label, choices, getSettings()[key], value => updateSettings({ [key]: value }));
}

// ---- sections
function barSection(): Gtk.Box {
    const box = section("Bar");
    const modes: Array<Choice<Settings["battery"]>> = [
        { label: "Auto", value: "auto" },
        { label: "Always", value: "always" },
        { label: "Never", value: "never" },
    ];
    box.append(barScaleRow());
    box.append(choiceRow("Battery", modes, getSettings().battery, battery => updateSettings({ battery })));
    box.append(note("Auto: shown when this machine has a battery"));
    box.append(settingSwitch("Show percentage", "batteryPercent"));
    box.append(settingSwitch("Warn when the battery runs low", "lowBatteryWarning"));
    return box;
}

// size of the bar, applied while dragging (modules/barScale.ts)
function barScaleRow(): Gtk.Box {
    const row = new Gtk.Box({ spacing: 12, cssClasses: ["st-row"] });
    row.append(new Gtk.Label({ label: "Size", xalign: 0 }));
    const scale = new Gtk.Scale({ hexpand: true, drawValue: false, cssClasses: ["qs-scale"] });
    scale.set_range(BAR_SCALE_MIN, BAR_SCALE_MAX);
    scale.set_increments(0.05, 0.1);
    scale.set_value(getSettings().barScale);
    scale.add_mark(1, Gtk.PositionType.BOTTOM, null);
    const value = new Gtk.Label({ widthChars: 5, xalign: 1 });
    const show = () => value.set_label(`${Math.round(getSettings().barScale * 100)}%`);
    show();
    scale.connect("value-changed", () => {
        updateSettings({ barScale: clampBarScale(scale.get_value()) });
        show();
    });
    const reset = iconButton("\u{F0450}", { cssClasses: ["qs-power"], tooltipText: "Original size" });
    reset.connect("clicked", () => scale.set_value(1));
    row.append(scale);
    row.append(value);
    row.append(reset);
    return row;
}

function quickSettingsSection(): Gtk.Box {
    const box = section("Quick settings");
    box.append(settingSwitch("Show Wi-Fi", "showWifi"));
    return box;
}

function powerSection(): Gtk.Box {
    const box = section("Power");
    const daemon = AstalPowerProfiles.get_default();
    const profiles = daemon.get_profiles().map(profile => profile.profile);
    if (profiles.length > 0) {
        const choices = profiles.map(profile => ({ label: PROFILE_LABELS[profile] ?? profile, value: profile }));
        box.append(choiceRow("Power profile", choices, daemon.get_active_profile(), profile => daemon.set_active_profile(profile)));
    } else {
        box.append(note("Power profiles: power-profiles-daemon isn't running"));
    }

    if (hasBacklight()) {
        const row = new Gtk.Box({ spacing: 12, cssClasses: ["st-row"] });
        row.append(new Gtk.Label({ label: "Brightness", xalign: 0 }));
        const scale = new Gtk.Scale({ hexpand: true, drawValue: false, cssClasses: ["qs-scale"] });
        scale.set_range(1, 100);
        execAsync(["brightnessctl", "-m", "-c", "backlight"])
            .then(out => scale.set_value(parseInt(out.split(",")[3]) || 50))
            .catch(() => scale.set_value(50));
        scale.connect("value-changed", () => {
            execAsync(["brightnessctl", "-q", "-c", "backlight", "set", `${Math.round(scale.get_value())}%`]).catch(() => {});
        });
        row.append(scale);
        box.append(row);
    }
    return box;
}

function displaySection(): Gtk.Box | null {
    const monitors = AstalHyprland.get_default().get_monitors().sort((a, b) => a.get_x() - b.get_x());
    if (monitors.length < 2) return null;
    const box = section("Display");
    const choices = monitors.map(monitor => ({ label: monitor.get_model() || monitor.get_name(), value: monitor.get_name() }));
    box.append(choiceRow("Main monitor", choices, mainMonitorName(), name => setMainMonitor(name)));
    box.append(note("Has the bar and the notifications. Picked by the monitor itself, not the port it is plugged into."));
    return box;
}

function touchpadSection(): Gtk.Box {
    const box = section("Touchpad");
    const missing = note("No touchpad found, these apply once one is connected");
    missing.set_visible(false);
    box.append(missing);
    execAsync(["hyprctl", "devices", "-j"]).then(out => {
        const mice: Array<{ name: string }> = JSON.parse(out).mice ?? [];
        missing.set_visible(!mice.some(mouse => /touchpad|trackpad/i.test(mouse.name)));
    }).catch(() => {});
    box.append(settingSwitch("Tap to click", "tapToClick"));
    box.append(settingSwitch("Natural scrolling", "naturalScroll"));
    box.append(settingSwitch("Ignore while typing", "disableWhileTyping"));
    box.append(settingSwitch("Swipe with 3 fingers between workspaces", "swipe"));
    return box;
}

function idleSection(): Gtk.Box {
    const box = section("Screen & idle");
    box.append(settingChoice("Dim the screens after", "dimAfter"));
    box.append(settingChoice("Lock after", "lockAfter"));
    box.append(settingChoice("Turn the screens off", "screenOffAfter"));
    box.append(settingChoice("Suspend after", "suspendAfter"));
    box.append(settingSwitch("Suspend only on battery", "suspendOnlyOnBattery"));
    box.append(note("Closing a laptop's lid suspends it and locks the screen first."));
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
        spacing: 18,
        cssClasses: ["auth-card", "st-card"],
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    const header = new Gtk.Box({ spacing: 10 });
    header.append(new Gtk.Label({ label: "\u{F0493}", cssClasses: ["auth-icon"] }));
    header.append(new Gtk.Label({ label: "Settings", cssClasses: ["auth-title"], xalign: 0, hexpand: true }));
    const closeButton = iconButton("\u{F0156}", { cssClasses: ["qs-power"], tooltipText: "Close (Escape)" });
    header.append(closeButton);
    card.append(header);

    const columns = new Gtk.Box({ spacing: 36 });
    const left = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 22, widthRequest: 380 });
    const right = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 22, widthRequest: 420 });
    left.append(barSection());
    left.append(quickSettingsSection());
    left.append(powerSection());
    const display = displaySection();
    if (display) left.append(display);
    right.append(touchpadSection());
    right.append(idleSection());
    columns.append(left);
    columns.append(right);
    card.append(columns);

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
        gdkmonitor: focusedMonitor(),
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
