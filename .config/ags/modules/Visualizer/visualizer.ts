// Visualizer: a bar island with a live frequency spectrum of what the speakers
// play (cava, through AstalCava). It only shows while sound is coming out and
// fades out again after a short silence. Clicking it makes the bars flash,
// a right click keeps that glow on (hyper glow) until the next right click.
// SUPER + SHIFT + A switches the island on / off.
//
// cava only runs while some app has a playing audio stream (WirePlumber says
// "running"), so it costs nothing while the computer is quiet. A running
// stream can still be silent (a paused video, a muted tab): the island waits
// for the bars to actually move before it shows.
import { Gdk, Gtk } from "ags/gtk4";
import AstalCava from "gi://AstalCava?version=0.1";
import AstalWp from "gi://AstalWp";
import GLib from "gi://GLib?version=2.0";
import Graphene from "gi://Graphene?version=1.0";
import Gsk from "gi://Gsk?version=4.0";
import GObject from "gnim/gobject";
import { getSettings, onSettingsChanged, updateSettings } from "../Settings/store";

const BARS = 30;
// a bar higher than this counts as sound
const SOUND_LEVEL = 0.02;
// sound must last this long before the island shows (a notification blip doesn't)
const SHOW_AFTER_US = 400_000;
// short gaps between tracks or notes don't count as silence
const GAP_US = 250_000;
// silence this long hides the island
const HIDE_AFTER_US = 2_000_000;
// the island stays this long after the last stream stopped: skipping a track
// stops the stream for a moment
const STOP_GRACE_MS = 1500;
// fade in / out, also the time the island takes to open or close its width
const FADE_MS = 450;

const audio = AstalWp.get_default()!.get_audio()!;
const { RUNNING } = AstalWp.NodeState;

// a bar this high (0..1) starts to glow
const GLOW_FROM = 0.45;
// how sharply the glow grows towards a full bar: e^(k·x), higher = later and steeper
const GLOW_CURVE = 3.5;
// blur and spread of the glow on a full bar, in bar widths
const GLOW_BLUR = 5;
const GLOW_SPREAD = 0.5;

// 0 at GLOW_FROM, 1 at a full bar, exponential in between: a half-high bar
// barely shimmers, a bar at the top blooms
function glowAmount(value: number): number {
    const x = (value - GLOW_FROM) / (1 - GLOW_FROM);
    if (x <= 0) return 0;
    return (Math.exp(GLOW_CURVE * Math.min(1, x)) - 1) / (Math.exp(GLOW_CURVE) - 1);
}
// the color of a silent bar: grey-blue (the muted text color), half see-through
const QUIET = { red: 196 / 255, green: 202 / 255, blue: 214 / 255, alpha: 0.45 };

// from QUIET at 0 to the peak color at 1; eased, so only loud bars get bright
function barColor(peak: Gdk.RGBA, value: number): Gdk.RGBA {
    const t = Math.pow(value, 1.4);
    const mix = (a: number, b: number) => a + (b - a) * t;
    return new Gdk.RGBA({
        red: mix(QUIET.red, peak.red),
        green: mix(QUIET.green, peak.green),
        blue: mix(QUIET.blue, peak.blue),
        alpha: mix(QUIET.alpha, peak.alpha),
    });
}

// a click lights every bar up: the flash starts above a full bar's glow
// (FLASH_GLOW times it) and fades out over FLASH_MS
const FLASH_GLOW = 2.2;
const FLASH_MS = 700;
// right click: hyper glow, the flash's full glow kept on until the next
// right click; it fades in and out over HYPER_FADE_MS
const HYPER_FADE_MS = 350;

// the bars, drawn from the middle up and down; the widget's CSS color is the
// color of a peak, quieter bars are dimmer, the loudest ones glow
class Spectrum extends Gtk.Widget {
    private values: number[] = []
    // monotonic time (µs) of the last click, 0 = no flash
    private flashStart = 0
    // hyper glow: on or off, and where its fade started (level and time)
    private hyper = false
    private hyperFrom = 0
    private hyperChanged = 0
    private tick = 0

    public setValues(values: number[]) {
        this.values = values;
        this.queue_draw();
    }

    public flash() {
        this.flashStart = GLib.get_monotonic_time();
        this.animate();
    }

    public setHyper(on: boolean) {
        if (on === this.hyper) return;
        this.hyperFrom = this.hyperLevel();
        this.hyperChanged = GLib.get_monotonic_time();
        this.hyper = on;
        this.animate();
    }

    // redraws every frame while the flash or a hyper fade runs, also when cava
    // has gone quiet and sends no more values
    private animate() {
        if (this.tick) return;
        this.tick = this.add_tick_callback(() => {
            this.queue_draw();
            if (this.flashAmount() > 0 || this.hyperFading()) return GLib.SOURCE_CONTINUE;
            this.tick = 0;
            this.flashStart = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    // 1 right after the click, down to 0 at FLASH_MS, falling fast at first
    private flashAmount(): number {
        if (this.flashStart === 0) return 0;
        const t = (GLib.get_monotonic_time() - this.flashStart) / 1000 / FLASH_MS;
        return t >= 1 ? 0 : Math.pow(1 - t, 2);
    }

    private hyperProgress(): number {
        return Math.min(1, (GLib.get_monotonic_time() - this.hyperChanged) / 1000 / HYPER_FADE_MS);
    }

    private hyperFading(): boolean {
        return this.hyperProgress() < 1;
    }

    // 0..1, eased from where the last fade started to on (1) or off (0)
    private hyperLevel(): number {
        const t = this.hyperProgress();
        const eased = t * t * (3 - 2 * t);
        const target = this.hyper ? 1 : 0;
        return this.hyperFrom + (target - this.hyperFrom) * eased;
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        const count = this.values.length;
        const width = this.get_width();
        const height = this.get_height();
        if (count === 0 || width <= 0 || height <= 0) return;
        const slot = width / count;
        const barWidth = Math.max(1, slot * 0.55);
        const radius = barWidth / 2;
        // the CSS color (the highlight color) is the color of a peak
        const peak = this.get_color();
        // a click's flash, or the hyper glow while it is on
        const flash = Math.max(this.flashAmount(), this.hyperLevel());
        for (let i = 0; i < count; i++) {
            const value = Math.min(1, Math.max(0, this.values[i]));
            // a dot even when quiet, so the island doesn't look empty
            const barHeight = Math.max(barWidth, value * height);
            const rect = new Graphene.Rect().init(
                i * slot + (slot - barWidth) / 2,
                (height - barHeight) / 2,
                barWidth,
                barHeight,
            );
            const rounded = new Gsk.RoundedRect().init_from_rect(rect, radius);
            // quiet bars are a dim grey-blue, they light up as they get higher
            // (all of them while a click flashes)
            const color = barColor(peak, Math.max(value, flash));
            // a glow on the high bars, growing exponentially to the top; a
            // click adds a glow stronger than a full bar's to every bar
            const glow = glowAmount(value) + flash * FLASH_GLOW;
            if (glow > 0.005) {
                const glowColor = peak.copy();
                // the color comes up faster than the size, so the start is soft but visible
                glowColor.alpha = peak.alpha * Math.min(1, 0.35 + 0.65 * Math.sqrt(Math.min(1, glow)));
                snapshot.append_outset_shadow(rounded, glowColor, 0, 0, barWidth * GLOW_SPREAD * glow, barWidth * GLOW_BLUR * glow);
            }
            snapshot.push_rounded_clip(rounded);
            snapshot.append_color(color, rect);
            snapshot.pop();
        }
    }
}

GObject.registerClass({ GTypeName: "VisualizerSpectrum", CssName: "spectrum" }, Spectrum);

// `ags request visualizer` (SUPER + SHIFT + A): switches the island on / off,
// kept in the settings so it stays that way after a restart
export function toggleVisualizer() {
    updateSettings({ visualizer: !getSettings().visualizer });
}

// The island sits in a revealer: it fades in and out (CSS opacity) while the
// revealer opens or closes its width, so the islands next to it slide aside
// instead of jumping. The revealer itself has none of the island look (see
// visualizer.scss), the box inside it is the island.
export default class Visualizer extends Gtk.Revealer {
    private cava = AstalCava.get_default()!
    // no "hoverable": the island doesn't light up under the mouse, a click flashes the bars
    private island = new Gtk.Box({ cssClasses: ["visualizer"] })
    private spectrum = new Spectrum({ cssClasses: ["visualizer-spectrum"] })
    private streamHandlers = new Map<AstalWp.Stream, number>()
    private playing = false
    private shown = false
    // monotonic times (µs) of the sound now and then
    private soundSince = 0
    private lastSound = 0
    // timeout that hides the island after the streams stopped, 0 = none
    private stopTimer = 0

    constructor() {
        super({
            cssClasses: ["visualizer-revealer"],
            transitionType: Gtk.RevealerTransitionType.SLIDE_LEFT,
            transitionDuration: FADE_MS,
            revealChild: false,
        });
        this.island.append(this.spectrum);
        this.set_child(this.island);

        // left click flashes the bars, right click switches the hyper glow on /
        // off. (Not ctrl + click: the bar never has the keyboard focus, so it
        // isn't told which modifier keys are held and sees a plain click.)
        const click = new Gtk.GestureClick({ button: 0 });
        click.connect("pressed", () => {
            if (click.get_current_button() === Gdk.BUTTON_SECONDARY) {
                updateSettings({ visualizerHyper: !getSettings().visualizerHyper });
            } else if (click.get_current_button() === Gdk.BUTTON_PRIMARY) {
                this.spectrum.flash();
            }
        });
        this.island.add_controller(click);

        this.cava.set_active(false);
        this.cava.set_bars(BARS);
        this.cava.set_framerate(60);
        this.cava.set_autosens(true);
        this.cava.set_stereo(false);
        // one channel: with two, the values are the bars of each channel in a row
        this.cava.set_channels(1);
        this.cava.connect("notify::values", () => this.onValues());

        // once faded out: no more drawing, and cava stops if nothing plays any more
        this.connect("notify::child-revealed", () => {
            if (this.get_child_revealed()) return;
            this.spectrum.setValues([]);
            this.syncCava();
        });

        audio.connect("stream-added", (_a, stream: AstalWp.Stream) => this.watchStream(stream));
        audio.connect("stream-removed", (_a, stream: AstalWp.Stream) => this.unwatchStream(stream));
        for (const stream of audio.get_streams() ?? []) this.watchStream(stream);
        onSettingsChanged((settings, changed) => {
            if (changed.includes("visualizer")) this.syncStreams();
            if (changed.includes("visualizerHyper")) this.spectrum.setHyper(settings.visualizerHyper);
        });
        this.spectrum.setHyper(getSettings().visualizerHyper);
        this.syncStreams();
    }

    private watchStream(stream: AstalWp.Stream) {
        if (this.streamHandlers.has(stream)) return;
        this.streamHandlers.set(stream, stream.connect("notify::state", () => this.syncStreams()));
        this.syncStreams();
    }

    private unwatchStream(stream: AstalWp.Stream) {
        const id = this.streamHandlers.get(stream);
        if (id !== undefined) stream.disconnect(id);
        this.streamHandlers.delete(stream);
        this.syncStreams();
    }

    // listening while switched on and any stream plays
    private syncStreams() {
        const running = [...this.streamHandlers.keys()].some(stream => stream.get_state() === RUNNING);
        const enabled = getSettings().visualizer;
        this.playing = enabled && running;
        if (this.playing) {
            this.cancelStop();
        } else if (enabled && this.shown) {
            // maybe just a skipped track: wait a moment before hiding
            if (this.stopTimer === 0) {
                this.stopTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STOP_GRACE_MS, () => {
                    this.stopTimer = 0;
                    this.stop();
                    return GLib.SOURCE_REMOVE;
                });
            }
        } else {
            // switched off, or not showing anyway
            this.cancelStop();
            this.stop();
        }
        this.syncCava();
    }

    private cancelStop() {
        if (this.stopTimer === 0) return;
        GLib.source_remove(this.stopTimer);
        this.stopTimer = 0;
    }

    private stop() {
        this.soundSince = 0;
        this.lastSound = 0;
        this.setShown(false);
    }

    // cava keeps running while the island fades out, so the bars sink to the
    // silence instead of freezing
    private syncCava() {
        const active = this.playing || this.get_reveal_child() || this.get_child_revealed();
        if (active !== this.cava.get_active()) this.cava.set_active(active);
    }

    private setShown(shown: boolean) {
        if (shown === this.shown) return;
        this.shown = shown;
        this.set_reveal_child(shown);
        if (shown) {
            this.island.add_css_class("visualizer-shown");
        } else {
            this.island.remove_css_class("visualizer-shown");
        }
    }

    private onValues() {
        const values = this.cava.get_values() ?? [];
        const now = GLib.get_monotonic_time();
        const loud = values.some(value => value > SOUND_LEVEL);
        if (loud) {
            if (this.soundSince === 0 || now - this.lastSound > GAP_US) this.soundSince = now;
            this.lastSound = now;
        }

        if (!this.shown) {
            if (this.playing && loud && now - this.soundSince >= SHOW_AFTER_US) this.setShown(true);
        } else if (now - this.lastSound >= HIDE_AFTER_US) {
            this.setShown(false);
        }
        if (this.shown || this.get_child_revealed()) this.spectrum.setValues(values);
    }
}

GObject.registerClass({ GTypeName: "Visualizer" }, Visualizer);
