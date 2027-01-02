// What is playing, next to the clock: a click pauses it or goes on, scrolling
// skips. Only there while something plays or is paused for a short while.
import { Gtk } from "ags/gtk4";
import { timeout, Timer } from "ags/time";
import AstalMpris from "gi://AstalMpris";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import IconLabel from "../iconLabel";
import { getSettings, onSettingsChanged } from "../Settings/store";

// a paused title stays this long
const PAUSED_TIME = 60_000;
const PLAYING = AstalMpris.PlaybackStatus.PLAYING;

export default class NowPlaying extends Gtk.Box {
    private mpris = AstalMpris.get_default()
    private icon = new IconLabel("\u{F0387}")
    private title = new Gtk.Label({ ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 32 })
    private player: AstalMpris.Player | null = null
    private pausedTimer: Timer | undefined
    private scrolled = 0

    constructor() {
        super({ cssClasses: ["hoverable", "now-playing"], visible: false });
        this.append(this.icon);
        this.append(this.title);

        const click = new Gtk.GestureClick();
        click.connect("pressed", () => this.player?.play_pause());
        this.add_controller(click);
        const scroll = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE });
        scroll.connect("scroll", (_controller, _dx, dy) => {
            // one skip per turn of the wheel, not one for each of its steps
            const now = Date.now();
            if (now - this.scrolled < 400) return true;
            this.scrolled = now;
            if (dy > 0) this.player?.next();
            else this.player?.previous();
            return true;
        });
        this.add_controller(scroll);

        const watch = (player: AstalMpris.Player) => {
            for (const prop of ["playback-status", "title", "artist"]) player.connect(`notify::${prop}`, () => this.sync());
            this.sync();
        };
        for (const player of this.mpris.get_players()) watch(player);
        this.mpris.connect("player-added", (_, player) => watch(player));
        this.mpris.connect("player-closed", () => this.sync());
        onSettingsChanged((_settings, changed) => {
            if (changed.includes("nowPlaying")) this.sync();
        });
        this.sync();
    }

    private sync() {
        const players = this.mpris.get_players();
        const playing = players.find(player => player.get_playback_status() === PLAYING);
        // the one that was paused stays until another one plays
        this.player = playing ?? (this.player && players.includes(this.player) ? this.player : null);
        const title = this.player?.get_title() ?? "";
        if (playing) {
            this.pausedTimer?.cancel();
            this.pausedTimer = undefined;
        } else if (this.player && !this.pausedTimer) {
            this.pausedTimer = timeout(PAUSED_TIME, () => {
                this.pausedTimer = undefined;
                this.player = null;
                this.sync();
            });
        }
        this.set_visible(getSettings().nowPlaying && this.player !== null && title !== "");
        this.icon.set_label(playing ? "\u{F0387}" : "\u{F03E4}");
        this.title.set_label(title);
        const artist = this.player?.get_artist();
        this.set_tooltip_text(`${title}${artist ? `\n${artist}` : ""}\nClick: pause, scroll: skip`);
    }
}

GObject.registerClass({ GTypeName: "NowPlaying" }, NowPlaying);
