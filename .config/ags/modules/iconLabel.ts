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
    // texts whose width is kept even while a narrower one is shown, see reserve()
    private reserved: string[] = []
    private align: "start" | "center" | "end" = "center"
    // the text is Pango markup (spans with their own color or alpha)
    private markup = false

    constructor(label: string = "", props?: Partial<Gtk.Widget.ConstructorProps>) {
        super(props);
        this.text = label;
    }

    public get_label(): string {
        return this.text;
    }

    // keep the width of the widest of these texts, so the label doesn't change
    // size with its text (a level going from 9% to 100%); a narrower text sits
    // in the middle, or on the left ("start") or right ("end")
    public reserve(texts: string[], align: "start" | "center" | "end" = "center") {
        this.reserved = texts;
        this.align = align;
        this.queue_resize();
    }

    // the label is Pango markup from now on, e.g. a faint part: <span alpha="25%">0</span>
    public set_use_markup(markup: boolean) {
        if (markup === this.markup) return;
        this.markup = markup;
        this.queue_resize();
    }

    public set_label(label: string) {
        if (label === this.text) return;
        this.text = label;
        this.queue_resize();
    }

    // a fresh layout each time: the font follows the CSS (the bar's size
    // setting changes it), and a font change resizes and redraws the widget
    private layout(text: string = this.text): [Pango.Layout, Pango.Rectangle, Pango.Rectangle] {
        const layout = this.create_pango_layout(null);
        if (this.markup) {
            layout.set_markup(text, -1);
        } else {
            layout.set_text(text, -1);
        }
        const [ink, logical] = layout.get_extents();
        return [layout, ink!, logical!];
    }

    vfunc_get_request_mode(): Gtk.SizeRequestMode {
        return Gtk.SizeRequestMode.CONSTANT_SIZE;
    }

    vfunc_measure(orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
        const [, ink, logical] = this.layout();
        let width = ink.width;
        for (const text of this.reserved) width = Math.max(width, this.layout(text)[1].width);
        const size = orientation === Gtk.Orientation.HORIZONTAL
            ? Math.ceil(width / Pango.SCALE)
            : Math.ceil(logical.height / Pango.SCALE);
        return [size, size, -1, -1];
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        if (!this.text) return;
        const [layout, ink, logical] = this.layout();
        const room = this.get_width() - ink.width / Pango.SCALE;
        const offset = this.align === "start" ? 0 : this.align === "end" ? room : room / 2;
        const x = offset - ink.x / Pango.SCALE;
        const y = (this.get_height() - logical.height / Pango.SCALE) / 2 - logical.y / Pango.SCALE;
        snapshot.save();
        // whole pixels: a glyph drawn between two pixels comes out blurred
        snapshot.translate(new Graphene.Point({ x: Math.round(x), y: Math.round(y) }));
        snapshot.append_layout(layout, this.get_color());
        snapshot.restore();
    }
}

GObject.registerClass({ GTypeName: "IconLabel", CssName: "label" }, IconLabel);

// markup with tabular digits: all as wide as each other, for numbers that change
export function tabular(text: string): string {
    return `<span font_features="tnum">${text}</span>`;
}

// a button with an icon (or a short text) centred by what it draws
export function iconButton(icon: string, props?: Partial<Gtk.Button.ConstructorProps>): Gtk.Button & { icon: IconLabel } {
    const button = new Gtk.Button(props) as Gtk.Button & { icon: IconLabel };
    button.icon = new IconLabel(icon);
    button.set_child(button.icon);
    return button;
}
