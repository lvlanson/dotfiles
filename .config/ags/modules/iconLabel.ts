// A label that is as wide as what it draws, not as wide as its glyphs' boxes.
// Nerd font icons keep empty room inside their box: the speaker of 󰖀 sits on
// the left and keeps space for waves that aren't drawn, the "1" or "%" of a
// text has a bearing on one side. A Gtk.Label centres the box, so the visible
// icon looks shifted inside its island or round button. This one measures the
// ink of its text and centres that; its height stays the line height, so it
// lines up with ordinary labels next to it. It takes the CSS of a label (its
// node is "label"): color, font and classes work as before.
import { Gtk } from "ags/gtk4";
import Graphene from "gi://Graphene?version=1.0";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";

export default class IconLabel extends Gtk.Widget {
    private text: string

    constructor(label: string = "", props?: Partial<Gtk.Widget.ConstructorProps>) {
        super(props);
        this.text = label;
    }

    public get_label(): string {
        return this.text;
    }

    public set_label(label: string) {
        if (label === this.text) return;
        this.text = label;
        this.queue_resize();
    }

    // a fresh layout each time: the font follows the CSS (the bar's size
    // setting changes it), and a font change resizes and redraws the widget
    private layout(): [Pango.Layout, Pango.Rectangle, Pango.Rectangle] {
        const layout = this.create_pango_layout(this.text);
        const [ink, logical] = layout.get_extents();
        return [layout, ink!, logical!];
    }

    vfunc_get_request_mode(): Gtk.SizeRequestMode {
        return Gtk.SizeRequestMode.CONSTANT_SIZE;
    }

    vfunc_measure(orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
        const [, ink, logical] = this.layout();
        const size = orientation === Gtk.Orientation.HORIZONTAL
            ? Math.ceil(ink.width / Pango.SCALE)
            : Math.ceil(logical.height / Pango.SCALE);
        return [size, size, -1, -1];
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        if (!this.text) return;
        const [layout, ink, logical] = this.layout();
        const x = (this.get_width() - ink.width / Pango.SCALE) / 2 - ink.x / Pango.SCALE;
        const y = (this.get_height() - logical.height / Pango.SCALE) / 2 - logical.y / Pango.SCALE;
        snapshot.save();
        // whole pixels: a glyph drawn between two pixels comes out blurred
        snapshot.translate(new Graphene.Point({ x: Math.round(x), y: Math.round(y) }));
        snapshot.append_layout(layout, this.get_color());
        snapshot.restore();
    }
}

GObject.registerClass({ GTypeName: "IconLabel", CssName: "label" }, IconLabel);

// a button with an icon (or a short text) centred by what it draws
export function iconButton(icon: string, props?: Partial<Gtk.Button.ConstructorProps>): Gtk.Button & { icon: IconLabel } {
    const button = new Gtk.Button(props) as Gtk.Button & { icon: IconLabel };
    button.icon = new IconLabel(icon);
    button.set_child(button.icon);
    return button;
}
