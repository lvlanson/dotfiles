// The clock, with the date if wanted (settings window: Bar). A click opens a
// month to look through and a timer (timer.ts).
import { Gtk } from "ags/gtk4";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import { iconButton, tabular } from "../iconLabel";
import Island from "../island";
import { getSettings, onSettingsChanged } from "../Settings/store";
import { clearBox } from "../ui";
import TimerBox from "./timer";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default class Clock extends Island {
    private weekday = new Gtk.Label({ xalign: 0, cssClasses: ["qs-value"] })
    private today = new Gtk.Button({ halign: Gtk.Align.START, cssClasses: ["cal-today"], tooltipText: "Back to today" })
    private month = new Gtk.Label({ hexpand: true, xalign: 0, cssClasses: ["cal-month"] })
    private weeks = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 })
    // the month shown, counted from this one
    private offset = 0
    private timer = new TimerBox(rest => {
        this.rest = rest;
        this.sync();
    })
    private rest: string | null = null

    constructor() {
        super("");
        this.islandLabel.set_use_markup(true);
        this.popover!.set_halign(Gtk.Align.START);
        this.popoverBox!.add_css_class("cal-panel");
        this.popoverBox!.set_spacing(16);

        const head = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
        head.append(this.weekday);
        head.append(this.today);
        this.today.connect("clicked", () => this.show_(0));
        this.popoverBox!.append(head);

        const bar = new Gtk.Box({ spacing: 4 });
        bar.append(this.month);
        for (const [icon, step, tooltip] of [["‹", -1, "Month before"], ["›", 1, "Next month"]] as const) {
            const button = iconButton(icon, { cssClasses: ["qs-back"], tooltipText: tooltip });
            button.connect("clicked", () => this.show_(this.offset + step));
            bar.append(button);
        }
        const calendar = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        calendar.append(bar);
        calendar.append(this.weeks);
        this.popoverBox!.append(calendar);
        const scroll = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE });
        scroll.connect("scroll", (_controller, _dx, dy) => {
            this.show_(this.offset + Math.sign(dy));
            return true;
        });
        calendar.add_controller(scroll);

        this.popoverBox!.append(this.timer);

        this.popover!.connect("show", () => this.show_(0));
        onSettingsChanged((_settings, changed) => {
            if (changed.includes("clockDate")) this.sync();
        });
        this.tick();
    }

    // wakes up when the minute changes instead of every second
    private tick() {
        this.sync();
        const wait = 60 - GLib.DateTime.new_now_local().get_seconds();
        // at most 30 s, so the time is right soon after waking from suspend
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.min(30_000, Math.ceil(wait * 1000) + 20), () => {
            this.tick();
            return GLib.SOURCE_REMOVE;
        });
    }

    private sync() {
        const now = GLib.DateTime.new_now_local();
        const date = now.format("%a %-e %b")!;
        const time = getSettings().clockDate ? `${date}   ${now.format("%H:%M")}` : now.format("%H:%M")!;
        this.islandLabel.set_label(tabular(this.rest === null ? time : `${time}   \u{F13AB} ${this.rest}`));
    }

    private show_(offset: number) {
        this.offset = offset;
        const now = GLib.DateTime.new_now_local();
        this.weekday.set_label(now.format("%A")!);
        this.today.set_label(now.format("%-e %B")!);
        const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0)!.add_months(offset)!;
        this.month.set_label(first.format("%B %Y")!);

        clearBox(this.weeks);
        const row = (week: string) => {
            // the number of the week, faint on the left
            const line = new Gtk.Box();
            line.append(new Gtk.Label({ label: week, widthRequest: 24, xalign: 0, cssClasses: ["cal-week"], tooltipText: week ? `Week ${week}` : null }));
            const box = new Gtk.Box({ homogeneous: true, hexpand: true });
            line.append(box);
            this.weeks.append(line);
            return box;
        };
        const names = row("");
        for (const day of DAYS) names.append(new Gtk.Label({ label: day, cssClasses: ["cal-name"] }));
        // Monday is the first day of the week. Always six weeks: the panel keeps its height
        const start = first.add_days(1 - first.get_day_of_week())!;
        for (let week = 0; week < 6; week++) {
            const box = row(String(start.add_days(week * 7)!.get_week_of_year()));
            for (let day = 0; day < 7; day++) {
                const date = start.add_days(week * 7 + day)!;
                const label = new Gtk.Label({ label: String(date.get_day_of_month()), cssClasses: ["cal-day"], halign: Gtk.Align.CENTER });
                if (date.get_month() !== first.get_month()) label.add_css_class("cal-other");
                if (date.format("%F") === now.format("%F")) label.add_css_class("cal-now");
                box.append(label);
            }
        }
    }
}

GObject.registerClass({ GTypeName: "BarClock" }, Clock);
