// Quiet for an hour: Do Not Disturb that ends by itself. A right click on the
// Quiet tile, on the bell or on the button in its panel starts it, the usual
// click ends it early. The end is kept in a file: Do Not Disturb outlives a
// restart of the bar, so its end has to as well.
import AstalNotifd from "gi://AstalNotifd?version=0.1";
import GLib from "gi://GLib?version=2.0";

const MINUTES = 60;
const FILE = `${GLib.get_user_state_dir()}/ags/quiet-until`;

// unix seconds, null while it doesn't end by itself
let until: number | null = null;
let ticking = false;
const listeners: Array<() => void> = [];

export function onQuietChanged(listener: () => void) {
    listeners.push(listener);
}

// "15:40", null while it doesn't end by itself
export function quietUntil(): string | null {
    return until === null ? null : GLib.DateTime.new_from_unix_local(until).format("%H:%M");
}

function set(end: number | null) {
    until = end;
    if (end === null) {
        GLib.unlink(FILE);
    } else {
        GLib.mkdir_with_parents(GLib.path_get_dirname(FILE), 0o755);
        GLib.file_set_contents(FILE, String(end));
        watch();
    }
    for (const listener of listeners) listener();
}

// by the clock, so time in suspend counts
function watch() {
    if (ticking) return;
    ticking = true;
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
        if (until !== null && Date.now() / 1000 >= until) AstalNotifd.get_default().set_dont_disturb(false);
        ticking = until !== null;
        return ticking;
    });
}

export function quietForAnHour() {
    const end = Math.round(Date.now() / 1000) + MINUTES * 60;
    AstalNotifd.get_default().set_dont_disturb(true);
    set(end);
}

// call once from app.tsx, after startNotifications()
export function startQuiet() {
    const notifd = AstalNotifd.get_default();
    // switched off, by hand or by the timer
    notifd.connect("notify::dont-disturb", () => {
        if (!notifd.get_dont_disturb() && until !== null) set(null);
    });
    try {
        const end = Number(new TextDecoder().decode(GLib.file_get_contents(FILE)[1]));
        if (!(end > 0) || !notifd.get_dont_disturb()) set(null);
        else if (end <= Date.now() / 1000) {
            set(null);
            notifd.set_dont_disturb(false);
        } else set(end);
    } catch {
        // nothing was running
    }
}
