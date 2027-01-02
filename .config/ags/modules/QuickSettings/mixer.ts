// volume mixer on the output page: a slider per application that has an audio
// stream open. An application with several streams (a browser opens one for
// every video or player) unfolds into a slider for each of them.
import { Gtk } from "ags/gtk4";
import { timeout, Timer } from "ags/time";
import AstalWp from "gi://AstalWp";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import IconLabel, { iconButton } from "../iconLabel";
import { percent, VOLUME_ICONS, volumeIcon } from "./volume";

const audio = AstalWp.get_default()!.get_audio()!;

// how long after the last move of a slider the volumes reported by pipewire
// are ignored: they arrive late and would pull the slider back while dragging
const SETTLE_TIME = 300;

// what Chromium and Electron apps call themselves; their binary says more
const GENERIC_NAMES = /^(chromium|electron|webrtc voiceengine)/i;

function appName(stream: AstalWp.Stream): string {
    const name = stream.get_pw_property("application.name") || stream.description || "";
    const binary = stream.get_pw_property("application.process.binary") || "";
    if (binary && (!name || GENERIC_NAMES.test(name))) {
        return binary.charAt(0).toUpperCase() + binary.slice(1);
    }
    return name || stream.get_pw_property("node.name") || "Unknown";
}

// mute button, slider and level
class LevelRow {
    public box = new Gtk.Box({ spacing: 8 })
    private icon: Gtk.Button & { icon: IconLabel }
    private scale: Gtk.Scale
    private value: Gtk.Label
    private updating = false
    private mute = false
    private settling: Timer | undefined

    constructor(onVolume: (volume: number) => void, onMute: () => void, private onSettled: () => void) {
        this.icon = iconButton("", { cssClasses: ["qs-slider-icon"] });
        this.icon.icon.reserve(VOLUME_ICONS, "start");
        this.icon.connect("clicked", onMute);
        this.scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1);
        this.scale.set_hexpand(true);
        this.scale.add_css_class("qs-scale");
        this.value = new Gtk.Label({ cssClasses: ["qs-value"], widthChars: 6, xalign: 1 });
        this.box.append(this.icon);
        this.box.append(this.scale);
        this.box.append(this.value);

        this.scale.connect("value-changed", () => {
            if (this.updating) return;
            const volume = this.scale.get_value() / 100;
            this.settling?.cancel();
            this.settling = timeout(SETTLE_TIME, () => {
                this.settling = undefined;
                this.onSettled();
            });
            this.showLevel(volume);
            onVolume(volume);
        });
        // the mouse wheel scrolls the page, also with the pointer on a slider:
        // switch off the scale's own scroll controller
        const controllers = this.scale.observe_controllers();
        for (let i = 0; i < controllers.get_n_items(); i++) {
            const controller = controllers.get_item(i);
            if (controller instanceof Gtk.EventControllerScroll) {
                controller.set_propagation_phase(Gtk.PropagationPhase.NONE);
            }
        }
    }

    // the user is moving the slider, or did a moment ago
    public get busy(): boolean {
        return this.settling !== undefined;
    }

    public update(volume: number, mute: boolean) {
        this.mute = mute;
        this.icon.set_tooltip_text(mute ? "Unmute" : "Mute");
        if (mute) {
            this.box.add_css_class("qs-muted");
        } else {
            this.box.remove_css_class("qs-muted");
        }
        if (this.busy) {
            this.showLevel(this.scale.get_value() / 100);
            return;
        }
        this.updating = true;
        try {
            this.scale.set_value(Math.min(volume, 1) * 100);
        } finally {
            this.updating = false;
        }
        this.showLevel(volume);
    }

    private showLevel(volume: number) {
        this.icon.icon.set_label(volumeIcon(volume, this.mute));
        this.value.set_label(this.mute ? "Muted" : percent(volume));
    }

    public destroy() {
        this.settling?.cancel();
        this.settling = undefined;
    }
}

interface Source {
    stream: AstalWp.Stream
    box: Gtk.Box
    label: Gtk.Label
    level: LevelRow
    handlers: number[]
    // its volume relative to the application's loudest source (0 to 1), so the
    // application's slider keeps the balance, even after it went down to 0
    share: number
}

// the card of an application
class AppCard {
    public box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["qs-channel"] })
    private header = new Gtk.Button({ cssClasses: ["qs-channel-device"] })
    private count = new Gtk.Label({ cssClasses: ["mixer-count"] })
    private level: LevelRow
    private list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["mixer-sources"] })
    private revealer = new Gtk.Revealer({ child: this.list, revealChild: false })
    private sources: Map<number, Source> = new Map()

    constructor(name: string) {
        const title = new Gtk.Box({ spacing: 8 });
        title.append(new Gtk.Label({ label: name, xalign: 0, hexpand: true, ellipsize: Pango.EllipsizeMode.END }));
        title.append(this.count);
        this.header.set_child(title);
        this.header.connect("clicked", () => this.unfold(!this.revealer.get_reveal_child()));
        this.level = new LevelRow(volume => this.setVolume(volume), () => this.toggleMute(), () => this.sync());
        this.box.append(this.header);
        this.box.append(this.level.box);
        this.box.append(this.revealer);
    }

    public get empty(): boolean {
        return this.sources.size === 0;
    }

    public add(stream: AstalWp.Stream) {
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
        const label = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["mixer-source"] });
        const level = new LevelRow(
            volume => stream.set_volume(volume),
            () => stream.set_mute(!stream.get_mute()),
            () => this.sync(),
        );
        box.append(label);
        box.append(level.box);
        this.list.append(box);
        this.sources.set(stream.id, {
            stream, box, label, level, share: 1,
            handlers: ["volume", "mute", "name"].map(prop => stream.connect(`notify::${prop}`, () => this.sync())),
        });
        this.sync();
    }

    public remove(id: number) {
        const source = this.sources.get(id);
        if (!source) return;
        for (const handler of source.handlers) source.stream.disconnect(handler);
        source.level.destroy();
        this.list.remove(source.box);
        this.sources.delete(id);
        this.sync();
    }

    public destroy() {
        this.level.destroy();
    }

    public unfold(open: boolean) {
        this.revealer.set_reveal_child(open && this.sources.size > 1);
        this.syncHeader();
    }

    private setVolume(volume: number) {
        for (const { stream, share } of this.sources.values()) stream.set_volume(volume * share);
    }

    // mutes all sources, or unmutes them if all of them are muted
    private toggleMute() {
        const sources = [...this.sources.values()];
        const mute = !sources.every(({ stream }) => stream.get_mute());
        for (const { stream } of sources) stream.set_mute(mute);
    }

    private sync() {
        const sources = [...this.sources.values()];
        if (sources.length === 0) return;
        const loudest = Math.max(...sources.map(({ stream }) => stream.get_volume()));
        // not while the application's slider moves: some sources already have
        // their new volume then and some don't
        if (!this.level.busy && loudest > 0) {
            for (const source of sources) source.share = source.stream.get_volume() / loudest;
        }
        this.level.update(loudest, sources.every(({ stream }) => stream.get_mute()));
        for (const { stream, label, level } of sources) {
            const name = stream.name || "Unnamed source";
            label.set_label(name);
            label.set_tooltip_text(name);
            level.update(stream.get_volume(), stream.get_mute());
        }
        if (sources.length < 2) this.revealer.set_reveal_child(false);
        this.syncHeader();
    }

    private syncHeader() {
        const many = this.sources.size > 1;
        // nothing to unfold: the name is just a caption
        this.header.set_can_target(many);
        this.header.set_focusable(many);
        this.count.set_visible(many);
        this.count.set_label(`${this.sources.size} sources ${this.revealer.get_reveal_child() ? "▾" : "▸"}`);
    }
}

// the applications, hidden while none has a stream open
export class AppMixer extends Gtk.Box {
    private cards: Map<string, AppCard> = new Map()
    // stream id -> application, a removed stream may not know its name anymore
    private apps: Map<number, string> = new Map()

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, visible: false, cssClasses: ["qs-group"] });
        this.append(new Gtk.Label({ label: "Applications", xalign: 0, cssClasses: ["qs-group-title"] }));
        for (const stream of audio.get_streams() ?? []) this.addStream(stream);
        audio.connect("stream-added", (_: unknown, stream: AstalWp.Stream) => this.addStream(stream));
        audio.connect("stream-removed", (_: unknown, stream: AstalWp.Stream) => this.removeStream(stream));
    }

    // folds all applications, e.g. when the panel closes
    public collapse() {
        for (const card of this.cards.values()) card.unfold(false);
    }

    private addStream(stream: AstalWp.Stream) {
        if (this.apps.has(stream.id)) return;
        const app = appName(stream);
        let card = this.cards.get(app);
        if (!card) {
            card = new AppCard(app);
            this.cards.set(app, card);
            this.append(card.box);
        }
        this.apps.set(stream.id, app);
        card.add(stream);
        this.set_visible(true);
    }

    private removeStream(stream: AstalWp.Stream) {
        const app = this.apps.get(stream.id);
        if (app === undefined) return;
        this.apps.delete(stream.id);
        const card = this.cards.get(app)!;
        card.remove(stream.id);
        if (card.empty) {
            card.destroy();
            this.remove(card.box);
            this.cards.delete(app);
        }
        this.set_visible(this.cards.size > 0);
    }
}

GObject.registerClass({ GTypeName: "AppMixer" }, AppMixer);
