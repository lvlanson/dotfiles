// Screen recording with HyprCapture (the plugin behind the screenshots): its
// tile in quick settings picks what to record, and while it runs a red dot with
// the time sits in the bar; a click there stops it. The plugin reports its
// state on a socket, one line of JSON per change.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import IconLabel, { tabular } from "../iconLabel";

export const RECORD_ICON = "\u{F044A}";
const SOCKET = `${GLib.get_user_runtime_dir()}/hyprcapture/recording.sock`;
// the plugin is gone for a moment when Hyprland reloads it
const RETRY_SECONDS = 15;

let startedAt: number | null = null;
const listeners: Array<() => void> = [];

Gio._promisify(Gio.SocketClient.prototype, "connect_async", "connect_finish");
Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");

export function isRecording(): boolean {
    return startedAt !== null;
}

export function onRecordingChanged(listener: () => void) {
    listeners.push(listener);
}

export function toggleRecording() {
    execAsync(["hyprctl", "eval", isRecording() ? "hl.plugin.hyprcapture.record_stop()" : 'hl.plugin.hyprcapture.record("region")'])
        .catch(err => print("recording failed:", err));
}

function update(line: string) {
    const state = JSON.parse(line);
    const next = state.active ? GLib.get_monotonic_time() / 1e6 - (state.elapsed ?? 0) : null;
    const changed = (next === null) !== (startedAt === null);
    startedAt = next;
    if (changed) for (const listener of listeners) listener();
}

async function follow() {
    try {
        const connection = await new Gio.SocketClient().connect_async(new Gio.UnixSocketAddress({ path: SOCKET }), null) as unknown as Gio.SocketConnection;
        const input = new Gio.DataInputStream({ baseStream: connection.get_input_stream() });
        while (true) {
            const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, null) as unknown as [string | null];
            if (line === null) break;
            if (line.trim()) update(line);
        }
        connection.close(null);
    } catch {
        // no plugin: try again later
    }
    update('{"active":false}');
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RETRY_SECONDS, () => {
        follow();
        return GLib.SOURCE_REMOVE;
    });
}

let following = false;

export default class RecordingTime extends Gtk.Box {
    private time = new IconLabel("", { cssClasses: ["rec-time"] })
    private ticking = false

    constructor() {
        super({ cssClasses: ["hoverable", "rec"], visible: false, tooltipText: "Recording the screen. Click to stop" });
        this.append(new IconLabel(RECORD_ICON, { cssClasses: ["rec-dot"] }));
        this.time.set_use_markup(true);
        this.append(this.time);
        const click = new Gtk.GestureClick();
        click.connect("pressed", () => toggleRecording());
        this.add_controller(click);
        onRecordingChanged(() => this.sync());
        if (!following) {
            following = true;
            follow();
        }
    }

    private sync() {
        this.set_visible(isRecording());
        if (!isRecording() || this.ticking) return;
        this.ticking = true;
        const show = () => {
            if (startedAt === null) {
                this.ticking = false;
                return GLib.SOURCE_REMOVE;
            }
            const seconds = Math.max(0, Math.floor(GLib.get_monotonic_time() / 1e6 - startedAt));
            this.time.set_label(tabular(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`));
            return GLib.SOURCE_CONTINUE;
        };
        show();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, show);
    }
}

GObject.registerClass({ GTypeName: "RecordingTime" }, RecordingTime);
