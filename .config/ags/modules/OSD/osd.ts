// The pill that shows a change of volume, microphone or brightness for a
// moment: icon, level and percentage, at the bottom of the monitor in use.
// There is one window, it moves to the focused monitor whenever it opens.
import { Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import { timeout, Timer } from "ags/time";
import Astal from "gi://Astal?version=4.0";
import AstalWp from "gi://AstalWp";
import IconLabel from "../iconLabel";
import { MAX_VOLUME } from "../QuickSettings/levelSlider";
import { percent, VOLUME_ICONS, volumeIcon } from "../QuickSettings/volume";
import { focusedMonitor } from "../ui";

const SHOW_TIME = 1500;
// must match the transition in osd.scss
const FADE_TIME = 200;
const BRIGHTNESS = "\u{F00E0}";
const MIC = "\u{F036C}";
const MIC_OFF = "\u{F036D}";

class Osd {
    private icon = new IconLabel("", { cssClasses: ["osd-icon"] })
    private bar = new Gtk.ProgressBar({ hexpand: true, valign: Gtk.Align.CENTER, cssClasses: ["osd-bar"] })
    private text = new Gtk.Label({ xalign: 1, widthChars: 5, cssClasses: ["osd-value"] })
    private message = new Gtk.Label({ visible: false })
    private pill = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, cssClasses: ["osd-pill"] })
    private window: Astal.Window
    private hideTimer: Timer | undefined

    constructor() {
        this.icon.reserve([...VOLUME_ICONS, BRIGHTNESS, MIC, MIC_OFF]);
        for (const child of [this.icon, this.bar, this.text, this.message]) this.pill.append(child);
        this.window = new Astal.Window({
            name: "osd",
            namespace: "osd",
            keymode: Astal.Keymode.NONE,
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.IGNORE,
            anchor: Astal.WindowAnchor.BOTTOM,
            canTarget: false,
            application: app,
        });
        this.window.set_child(this.pill);
    }

    public level(icon: string, value: number, max = 1, muted = false) {
        this.icon.set_label(icon);
        this.bar.set_fraction(Math.min(1, value / max));
        this.text.set_label(muted ? "Muted" : percent(value));
        this.show(false);
        if (muted) this.pill.add_css_class("osd-muted");
        else this.pill.remove_css_class("osd-muted");
    }

    public note(icon: string, text: string) {
        this.icon.set_label(icon);
        this.message.set_label(text);
        this.show(true);
    }

    private show(message: boolean) {
        this.bar.set_visible(!message);
        this.text.set_visible(!message);
        this.message.set_visible(message);
        // a note is narrower than a level: drop the remembered size
        this.window.set_default_size(-1, -1);
        if (!this.window.get_visible()) {
            const monitor = focusedMonitor();
            if (monitor) this.window.gdkmonitor = monitor;
            this.window.set_visible(true);
        }
        // one frame later, so the fade in is seen
        timeout(16, () => this.pill.add_css_class("osd-shown"));
        this.hideTimer?.cancel();
        this.hideTimer = timeout(SHOW_TIME, () => {
            this.pill.remove_css_class("osd-shown");
            this.hideTimer = timeout(FADE_TIME, () => {
                this.hideTimer = undefined;
                this.window.set_visible(false);
            });
        });
    }
}

let osd: Osd | null = null;

// calls back on every later change, also of another default device
function follow(kind: "speaker" | "microphone", callback: (endpoint: AstalWp.Endpoint, what: "volume" | "mute") => void) {
    const audio = AstalWp.get_default()!.get_audio()!;
    let endpoint: AstalWp.Endpoint | null = null;
    let handlers: number[] = [];
    // a device that just became the default reports its level once: no change
    let last = { id: -1, volume: 0, mute: false };
    const bind = () => {
        for (const id of handlers) endpoint?.disconnect(id);
        endpoint = kind === "speaker" ? audio.get_default_speaker() : audio.get_default_microphone();
        if (!endpoint) return;
        const current = endpoint;
        last = { id: current.id, volume: current.get_volume(), mute: current.get_mute() };
        const changed = (what: "volume" | "mute") => {
            const now = { id: current.id, volume: current.get_volume(), mute: current.get_mute() };
            const same = now.id === last.id && Math.abs(now.volume - last.volume) < 0.001 && now.mute === last.mute;
            const switched = now.id !== last.id;
            last = now;
            if (!same && !switched) callback(current, what);
        };
        handlers = [
            current.connect("notify::volume", () => changed("volume")),
            current.connect("notify::mute", () => changed("mute")),
        ];
    };
    audio.connect(`notify::default-${kind}`, bind);
    bind();
}

export function showVolume(volume: number, mute: boolean) {
    osd?.level(volumeIcon(volume, mute), volume, volume > 1.005 ? MAX_VOLUME : 1, mute);
}

export function showMicrophone(mute: boolean) {
    osd?.note(mute ? MIC_OFF : MIC, mute ? "Microphone muted" : "Microphone on");
}

// `ags request osd brightness`, after brightnessctl changed it (keybinds.lua)
export async function showBrightness() {
    try {
        // "device,class,current,percent%,max"
        const level = parseInt((await execAsync(["brightnessctl", "-m", "-c", "backlight"])).split(",")[3]);
        if (!isNaN(level)) osd?.level(BRIGHTNESS, level / 100);
    } catch (err) {
        print("brightness osd failed:", err);
    }
}

export function startOsd() {
    osd = new Osd();
    // the levels settle while WirePlumber connects
    timeout(1000, () => {
        follow("speaker", endpoint => showVolume(endpoint.get_volume(), endpoint.get_mute()));
        follow("microphone", (endpoint, what) => {
            if (what === "mute") showMicrophone(endpoint.get_mute());
        });
    });
}

// for the tests
export function osdPill(): Gtk.Widget {
    return (osd as any).pill;
}
