// Media players: one card per MPRIS player (Spotify, Firefox, mpv, ...) with
// cover, title, artist, a seek bar and previous / play-pause / next. Shown at
// the bottom of the quick settings panel; the section hides itself while no
// player is open. The playing players come first.
import { Gtk } from "ags/gtk4";
import AstalMpris from "gi://AstalMpris?version=0.1";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";
import IconLabel, { iconButton } from "../iconLabel";

const mpris = AstalMpris.get_default();
const { PLAYING } = AstalMpris.PlaybackStatus;

const ICON_PLAY = "󰐊";
const ICON_PAUSE = "󰏤";
const ICON_PREV = "󰒮";
const ICON_NEXT = "󰒭";
const ICON_NO_COVER = "󰎆";

// playerctld mirrors whichever player was active last: it would be a second
// card for the same player
function shown(player: AstalMpris.Player): boolean {
    return !player.get_bus_name().endsWith(".playerctld");
}

// 83 -> "1:23", 3725 -> "1:02:05"
function time(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const COVER_SIZE = 112;

// a Gtk.Picture asks for the size of its image (a wide video thumbnail would
// stretch the card): this one is always a square, cropped by ContentFit.COVER
class Cover extends Gtk.Picture {
    vfunc_measure(_orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
        return [COVER_SIZE, COVER_SIZE, -1, -1];
    }
}

GObject.registerClass({ GTypeName: "MediaCover" }, Cover);

// the cover once more behind the card: blurred and darkened in the CSS. It asks
// for no room of its own
class Backdrop extends Gtk.Picture {
    vfunc_measure(_orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
        return [0, 0, -1, -1];
    }
}

GObject.registerClass({ GTypeName: "MediaBackdrop" }, Backdrop);

class PlayerCard extends Gtk.Overlay {
    public readonly player: AstalMpris.Player
    private handlers: number[] = []
    private backdrop = new Backdrop({ contentFit: Gtk.ContentFit.COVER, cssClasses: ["media-backdrop"], visible: false })
    private cover = new Cover({ contentFit: Gtk.ContentFit.COVER, cssClasses: ["media-cover"] })
    private noCover = new IconLabel(ICON_NO_COVER, { cssClasses: ["media-no-cover"] })
    private coverStack = new Gtk.Stack({ cssClasses: ["media-cover-box"], overflow: Gtk.Overflow.HIDDEN })
    private title = new Gtk.Label({ xalign: 0, wrap: true, wrapMode: Pango.WrapMode.WORD_CHAR, lines: 2, ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 1, hexpand: true, cssClasses: ["media-title"] })
    private artist = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["media-artist"] })
    private source = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["media-source"] })
    private seek = new Gtk.Scale({ hexpand: true, cssClasses: ["qs-scale", "media-seek"] })
    private elapsed = new Gtk.Label({ cssClasses: ["media-time"] })
    private total = new Gtk.Label({ cssClasses: ["media-time"] })
    private seekRow = new Gtk.Box({ spacing: 8 })
    private prev = iconButton(ICON_PREV, { cssClasses: ["media-button"], tooltipText: "Previous" })
    private playPause = iconButton(ICON_PLAY, { cssClasses: ["media-button", "media-play"] })
    private next = iconButton(ICON_NEXT, { cssClasses: ["media-button"], tooltipText: "Next" })
    // after a seek the player reports its old position for a moment
    private seekedAt = 0

    constructor(player: AstalMpris.Player) {
        super({ cssClasses: ["media-card"], overflow: Gtk.Overflow.HIDDEN });
        this.player = player;
        const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, cssClasses: ["media-content"] });
        this.set_child(this.backdrop);
        this.add_overlay(content);
        this.set_measure_overlay(content, true);

        // a large cover on the left; on its right the player, title, artist
        // and the buttons at the bottom; the seek bar runs under both
        const top = new Gtk.Box({ spacing: 12 });
        this.coverStack.add_named(this.cover, "cover");
        this.coverStack.add_named(this.noCover, "none");
        this.coverStack.set_size_request(COVER_SIZE, COVER_SIZE);
        this.coverStack.set_valign(Gtk.Align.START);
        top.append(this.coverStack);
        const side = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, spacing: 8 });
        const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, vexpand: true });
        text.append(this.source);
        text.append(this.title);
        text.append(this.artist);
        side.append(text);
        const controls = new Gtk.Box({ spacing: 8, halign: Gtk.Align.START, valign: Gtk.Align.END });
        controls.append(this.prev);
        controls.append(this.playPause);
        controls.append(this.next);
        side.append(controls);
        top.append(side);
        content.append(top);

        // seek bar
        this.seek.set_range(0, 1);
        this.seek.connect("change-value", (_scale, _scroll, value: number) => {
            this.seekedAt = GLib.get_monotonic_time();
            player.set_position(Math.max(0, value));
            this.elapsed.set_label(time(value));
            return false;
        });
        this.seekRow.append(this.elapsed);
        this.seekRow.append(this.seek);
        this.seekRow.append(this.total);
        content.append(this.seekRow);

        this.prev.connect("clicked", () => player.previous());
        this.playPause.connect("clicked", () => player.play_pause());
        this.next.connect("clicked", () => player.next());

        // clicking the text brings the player's window up
        const raise = new Gtk.GestureClick();
        raise.connect("released", () => {
            if (player.get_can_raise()) player.raise();
        });
        text.add_controller(raise);

        const watch = (props: string[], sync: () => void) => {
            for (const prop of props) this.handlers.push(player.connect(`notify::${prop}`, sync));
            sync();
        };
        watch(["title", "artist", "album", "identity"], () => this.syncText());
        watch(["cover-art"], () => this.syncCover());
        watch(["playback-status", "can-play", "can-pause", "can-go-next", "can-go-previous"], () => this.syncControls());
        watch(["length", "can-seek"], () => this.syncLength());
        watch(["position"], () => this.syncPosition());
    }

    public disconnectPlayer() {
        for (const id of this.handlers) this.player.disconnect(id);
        this.handlers = [];
    }

    private syncText() {
        const p = this.player;
        const title = p.get_title() || "Unknown title";
        const artist = p.get_artist() || p.get_album_artist() || p.get_album() || "";
        this.title.set_label(title);
        this.title.set_tooltip_text(title);
        this.artist.set_label(artist);
        this.artist.set_visible(artist !== "");
        this.source.set_label(p.get_identity() || p.get_bus_name().replace("org.mpris.MediaPlayer2.", ""));
    }

    private syncCover() {
        const path = this.player.get_cover_art();
        if (path && GLib.file_test(path, GLib.FileTest.EXISTS)) {
            this.cover.set_filename(path);
            this.backdrop.set_paintable(this.cover.get_paintable());
            this.backdrop.set_visible(true);
            this.coverStack.set_visible_child_name("cover");
        } else {
            this.cover.set_filename(null);
            this.backdrop.set_visible(false);
            this.coverStack.set_visible_child_name("none");
        }
    }

    private syncControls() {
        const p = this.player;
        const playing = p.get_playback_status() === PLAYING;
        this.playPause.icon.set_label(playing ? ICON_PAUSE : ICON_PLAY);
        this.playPause.set_tooltip_text(playing ? "Pause" : "Play");
        this.playPause.set_sensitive(playing ? p.get_can_pause() : p.get_can_play());
        this.prev.set_sensitive(p.get_can_go_previous());
        this.next.set_sensitive(p.get_can_go_next());
    }

    private syncLength() {
        const length = this.player.get_length();
        // live streams and some browser tabs have no length
        const known = length > 0;
        this.seekRow.set_visible(known);
        if (!known) return;
        this.seek.set_range(0, length);
        this.seek.set_sensitive(this.player.get_can_seek());
        this.total.set_label(time(length));
        this.syncPosition();
    }

    private syncPosition() {
        if (GLib.get_monotonic_time() - this.seekedAt < 1_000_000) return;
        const position = this.player.get_position();
        if (position < 0) return;
        this.seek.set_value(position);
        this.elapsed.set_label(time(position));
    }
}

GObject.registerClass({ GTypeName: "MediaPlayerCard" }, PlayerCard);

export class MediaPlayers extends Gtk.Box {
    private list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 })
    private cards = new Map<AstalMpris.Player, { card: PlayerCard, statusHandler: number }>()

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL });
        const scroll = new Gtk.ScrolledWindow({
            hscrollbarPolicy: Gtk.PolicyType.NEVER,
            propagateNaturalHeight: true,
            maxContentHeight: 380,
        });
        scroll.set_child(this.list);
        this.append(scroll);

        mpris.connect("player-added", (_m, player: AstalMpris.Player) => this.addPlayer(player));
        mpris.connect("player-closed", (_m, player: AstalMpris.Player) => this.removePlayer(player));
        for (const player of mpris.get_players()) this.addPlayer(player);
        this.sync();
    }

    private addPlayer(player: AstalMpris.Player) {
        if (this.cards.has(player) || !shown(player)) return;
        const card = new PlayerCard(player);
        const statusHandler = player.connect("notify::playback-status", () => this.sort());
        this.cards.set(player, { card, statusHandler });
        this.list.append(card);
        this.sync();
    }

    private removePlayer(player: AstalMpris.Player) {
        const entry = this.cards.get(player);
        if (!entry) return;
        player.disconnect(entry.statusHandler);
        entry.card.disconnectPlayer();
        this.list.remove(entry.card);
        this.cards.delete(player);
        this.sync();
    }

    private sync() {
        this.set_visible(this.cards.size > 0);
        this.sort();
    }

    // playing players first, otherwise in the order they appeared
    private sort() {
        let previous: Gtk.Widget | null = null;
        const cards = [...this.cards.values()].map(entry => entry.card);
        const playing = cards.filter(card => card.player.get_playback_status() === PLAYING);
        const rest = cards.filter(card => card.player.get_playback_status() !== PLAYING);
        for (const card of [...playing, ...rest]) {
            this.list.reorder_child_after(card, previous);
            previous = card;
        }
    }
}

GObject.registerClass({ GTypeName: "MediaPlayers" }, MediaPlayers);
