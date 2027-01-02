// A countdown in the clock's panel: 5, 15 or 25 minutes, or any other length.
// The rest of it shows next to the time; at the end a notification stays on
// screen until it is closed.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import { iconButton } from "../iconLabel";

const PRESETS = [5, 15, 25];
const MAX_MINUTES = 600;

function clockTime(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(s / 3600);
    const rest = `${String(Math.floor((s % 3600) / 60)).padStart(h > 0 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
    return h > 0 ? `${h}:${rest}` : rest;
}

export default class TimerBox extends Gtk.Box {
    // wall clock, so the time in suspend counts too
    private end: number | null = null
    private minutes = 0
    private setup = new Gtk.Box({ spacing: 8, homogeneous: true })
    private running = new Gtk.Box({ spacing: 8, visible: false, cssClasses: ["timer-running"] })
    private rest = new Gtk.Label({ xalign: 0, hexpand: true, cssClasses: ["timer-rest"] })

    // onTick: the rest of the time as text, null without a timer
    constructor(private onTick: (rest: string | null) => void) {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, cssClasses: ["qs-group"] });
        this.append(new Gtk.Label({ label: "Timer", xalign: 0, cssClasses: ["qs-group-title"] }));
        for (const minutes of PRESETS) {
            const button = new Gtk.Button({ label: `${minutes} min`, cssClasses: ["timer-preset"], hexpand: true });
            button.connect("clicked", () => this.start(minutes));
            this.setup.append(button);
        }
        const own = new Gtk.Entry({ placeholderText: "min", widthChars: 4, maxWidthChars: 4, maxLength: 3, xalign: 0.5, inputPurpose: Gtk.InputPurpose.DIGITS, cssClasses: ["timer-own"], tooltipText: "Minutes, then Enter" });
        own.connect("activate", () => {
            const minutes = parseInt(own.get_text());
            if (minutes > 0) this.start(Math.min(MAX_MINUTES, minutes));
            own.set_text("");
        });
        this.setup.append(own);
        this.append(this.setup);

        this.running.append(this.rest);
        const more = new Gtk.Button({ label: "+5 min", cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER });
        more.connect("clicked", () => {
            if (this.end === null) return;
            this.end += 5 * 60;
            this.minutes += 5;
            this.tick();
        });
        const stop = iconButton("\u{F0156}", { cssClasses: ["qs-small-button"], tooltipText: "Stop the timer", valign: Gtk.Align.CENTER });
        stop.connect("clicked", () => this.stop());
        this.running.append(more);
        this.running.append(stop);
        this.append(this.running);
    }

    public start(minutes: number) {
        const ticking = this.end !== null;
        this.minutes = minutes;
        this.end = Date.now() / 1000 + minutes * 60;
        this.setup.set_visible(false);
        this.running.set_visible(true);
        this.tick();
        if (!ticking) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => this.tick());
    }

    public stop() {
        this.end = null;
        this.setup.set_visible(true);
        this.running.set_visible(false);
        this.onTick(null);
    }

    private tick(): boolean {
        if (this.end === null) return GLib.SOURCE_REMOVE;
        const left = this.end - Date.now() / 1000;
        if (left <= 0) {
            const minutes = this.minutes;
            this.stop();
            // critical: it stays until it is closed
            execAsync(["notify-send", "-a", "Timer", "-u", "critical", "Time is up", `${minutes} minute${minutes === 1 ? "" : "s"}`])
                .catch(err => print("timer: notification failed:", err));
            return GLib.SOURCE_REMOVE;
        }
        const text = clockTime(left);
        this.rest.set_label(text);
        this.onTick(text);
        return GLib.SOURCE_CONTINUE;
    }
}

GObject.registerClass({ GTypeName: "ClockTimer" }, TimerBox);
