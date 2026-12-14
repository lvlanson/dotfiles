// Battery island: charge level, charging state and time left (tooltip), and a
// notification when the battery runs low. Shown when the machine has a battery,
// or always / never (settings window: Bar → Battery).
import AstalBattery from "gi://AstalBattery?version=0.1";
import { execAsync } from "ags/process";
import GObject from "gnim/gobject";
import Island from "../island";
import { getSettings, onSettingsChanged } from "../Settings/store";

// nerd font battery icons for 10 % .. 100 %
const DISCHARGING = ["\u{F007A}", "\u{F007B}", "\u{F007C}", "\u{F007D}", "\u{F007E}", "\u{F007F}", "\u{F0080}", "\u{F0081}", "\u{F0082}", "\u{F0079}"];
const CHARGING = ["\u{F089C}", "\u{F0086}", "\u{F0087}", "\u{F0088}", "\u{F089D}", "\u{F0089}", "\u{F089E}", "\u{F008A}", "\u{F008B}", "\u{F0085}"];
const NO_BATTERY = "\u{F0091}";

// warnings when discharging below these levels (percent), the last one is urgent
const WARN_AT = [15, 5];

function duration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export default class Battery extends Island {
    private battery = AstalBattery.get_default()
    // the lowest warning level already shown in this discharge
    private warned = 101

    constructor() {
        super(NO_BATTERY, false);
        this.islandLabel.set_margin_end(4);

        for (const prop of ["percentage", "charging", "state", "is-present", "time-to-empty", "time-to-full"]) {
            this.battery.connect(`notify::${prop}`, () => this.sync());
        }
        onSettingsChanged((_settings, changed) => {
            if (changed.includes("battery") || changed.includes("batteryPercent")) this.sync();
        });
        this.sync();
    }

    private sync() {
        const settings = getSettings();
        const present = this.battery.get_is_present();
        this.set_visible(settings.battery === "always" || (settings.battery === "auto" && present));
        if (!present) {
            this.islandLabel.set_label(NO_BATTERY);
            this.set_tooltip_text("No battery");
            return;
        }

        const percent = Math.round(this.battery.get_percentage() * 100);
        const charging = this.battery.get_charging();
        const full = this.battery.get_state() === AstalBattery.State.FULLY_CHARGED;
        const icons = charging || full ? CHARGING : DISCHARGING;
        const icon = icons[Math.min(9, Math.max(0, Math.ceil(percent / 10) - 1))];
        this.islandLabel.set_label(settings.batteryPercent ? `${icon} ${percent}%` : icon);

        let tooltip = `Battery ${percent} %`;
        if (full) {
            tooltip += ", full";
        } else if (charging) {
            const left = this.battery.get_time_to_full();
            tooltip += left > 0 ? `, full in ${duration(left)}` : ", charging";
        } else {
            const left = this.battery.get_time_to_empty();
            if (left > 0) tooltip += `, ${duration(left)} left`;
        }
        this.set_tooltip_text(tooltip);

        if (!charging && percent <= WARN_AT[0]) {
            this.add_css_class("battery-low");
        } else {
            this.remove_css_class("battery-low");
        }
        this.warn(percent, charging || full);
    }

    private warn(percent: number, plugged: boolean) {
        if (plugged) {
            this.warned = 101;
            return;
        }
        const level = WARN_AT.filter(at => percent <= at).pop();
        if (level === undefined || level >= this.warned) return;
        this.warned = level;
        if (!getSettings().lowBatteryWarning) return;
        const urgent = level === WARN_AT[WARN_AT.length - 1];
        execAsync([
            "notify-send", "-a", "Battery", "-i", "battery-caution",
            "-u", urgent ? "critical" : "normal",
            urgent ? "Battery almost empty" : "Battery low",
            `${percent} % left, plug in the charger`,
        ]).catch(err => print("battery: warning failed:", err));
    }
}

GObject.registerClass({ GTypeName: "Battery" }, Battery);
