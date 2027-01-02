// A tall slider with its icon, name and level written on it. The filled part is
// a darker shade of the accent with a bright mark at the foot of the level; grey while muted
// or resting (a microphone nobody listens to). Above 100% it reaches to 140%, as
// far as the volume keys go, with a line at 100%. The lights use it for their
// brightness (Hue/hue.ts).
import { Gtk } from "ags/gtk4";
import { timeout, Timer } from "ags/time";
import Gdk from "gi://Gdk?version=4.0";
import Graphene from "gi://Graphene?version=1.0";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import { accentRgb, onAccentChanged } from "../theme";
import { toggleClass } from "../ui";

export const MAX_VOLUME = 1.4;
// the icon's place on the left, it is a button
const ICON_ROOM = 44;
const PADDING = 14;
// the mark at the level stays below the name
const MARK_HEIGHT = 9;
// how long after the last move the volume reported back is ignored: it arrives
// late and would pull the slider back while dragging
const SETTLE_TIME = 400;

class LevelText extends Gtk.Widget {
    public icon = ""
    public name = ""
    public value = ""
    public fraction = 0
    public mark: number | null = null
    public filled = true

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        const width = this.get_width(), height = this.get_height();
        const color = this.get_color();
        const line = (fraction: number, rgba: Gdk.RGBA, size: number, tall = height) =>
            snapshot.append_color(rgba, new Graphene.Rect().init(Math.round(width * fraction) - size, height - tall, size, tall));
        if (this.filled && this.fraction > 0.01 && this.fraction < 0.99) {
            const [r, g, b] = accentRgb();
            line(this.fraction, new Gdk.RGBA({ red: r / 255, green: g / 255, blue: b / 255, alpha: 1 }), 3, MARK_HEIGHT);
        }
        if (this.mark !== null) line(this.mark, new Gdk.RGBA({ red: 1, green: 1, blue: 1, alpha: 0.5 }), 1);

        const draw = (layout: Pango.Layout, x: number) => {
            const [, logical] = layout.get_pixel_extents();
            snapshot.save();
            snapshot.translate(new Graphene.Point({ x: Math.round(x), y: Math.round((height - logical!.height) / 2) }));
            snapshot.append_layout(layout, color);
            snapshot.restore();
        };
        const icon = this.create_pango_layout(this.icon);
        const big = this.get_pango_context().get_font_description()!.copy()!;
        big.set_absolute_size(18 * Pango.SCALE);
        icon.set_font_description(big);
        draw(icon, PADDING);
        const value = this.create_pango_layout(this.value);
        const [, room] = value.get_pixel_extents();
        draw(value, width - PADDING - room!.width);
        const name = this.create_pango_layout(this.name);
        name.set_width(Math.max(0, width - ICON_ROOM - 2 * PADDING - room!.width) * Pango.SCALE);
        name.set_ellipsize(Pango.EllipsizeMode.END);
        draw(name, ICON_ROOM);
    }
}

GObject.registerClass({ GTypeName: "QsLevelText", CssName: "label" }, LevelText);

export default class LevelSlider extends Gtk.Overlay {
    private scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
    private text = new LevelText({ canTarget: false })
    private muteButton = new Gtk.Button({ cssClasses: ["qs-level-icon"], halign: Gtk.Align.START, widthRequest: ICON_ROOM })
    private updating = false
    private moving: Timer | undefined
    private volume = 0
    private mute = false
    private resting = false

    // hints: what a click on the icon does, while on and while off. wheel: false
    // leaves the mouse wheel to the page the slider is on
    constructor(onVolume: (volume: number) => void, onMute: () => void, private hints = ["Mute", "Unmute"], wheel = true) {
        super({ hexpand: true });
        if (!wheel) {
            const controllers = this.scale.observe_controllers();
            for (let i = 0; i < controllers.get_n_items(); i++) {
                const controller = controllers.get_item(i);
                if (controller instanceof Gtk.EventControllerScroll) controller.set_propagation_phase(Gtk.PropagationPhase.NONE);
            }
        }
        this.scale.add_css_class("qs-level");
        this.set_child(this.scale);
        this.add_overlay(this.text);
        this.add_overlay(this.muteButton);
        this.muteButton.connect("clicked", onMute);
        this.scale.connect("value-changed", () => {
            if (this.updating) return;
            this.volume = this.scale.get_value() / 100;
            this.moving?.cancel();
            this.moving = timeout(SETTLE_TIME, () => {
                this.moving = undefined;
                this.sync();
            });
            this.show_();
            onVolume(this.volume);
        });
        onAccentChanged(() => this.text.queue_draw());
    }

    public update(volume: number, mute: boolean, icon: string, name: string, value: string) {
        this.mute = mute;
        this.text.icon = icon;
        this.text.name = name;
        this.text.value = value;
        this.muteButton.set_tooltip_text(this.hints[mute ? 1 : 0]);
        if (!this.moving) this.volume = volume;
        this.sync();
    }

    // grey, although it isn't muted. Shown with the next update()
    public setResting(resting: boolean) {
        this.resting = resting;
    }

    private sync() {
        if (!this.moving) {
            this.updating = true;
            this.scale.set_range(0, this.volume > 1.005 ? MAX_VOLUME * 100 : 100);
            this.scale.set_value(this.volume * 100);
            this.updating = false;
        }
        this.show_();
    }

    private show_() {
        const max = this.scale.get_adjustment().get_upper() / 100;
        this.text.fraction = Math.min(1, this.volume / max);
        this.text.mark = max > 1 ? 1 / max : null;
        this.text.filled = !this.mute && !this.resting;
        toggleClass(this, "qs-resting", this.resting);
        toggleClass(this, "qs-muted", this.mute);
        this.text.queue_draw();
    }
}

GObject.registerClass({ GTypeName: "QsLevelSlider" }, LevelSlider);
