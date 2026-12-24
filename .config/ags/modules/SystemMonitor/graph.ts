// A small area graph of the last samples, the newest on the right. The line has
// the widget's CSS color, a second series is drawn as a muted line without an
// area. Its size comes from CSS (min-width / min-height).
import { Gdk, Gtk } from "ags/gtk4";
import Graphene from "gi://Graphene?version=1.0";
import Gsk from "gi://Gsk?version=4.0";
import GObject from "gnim/gobject";
import { HISTORY } from "./stats";

const LINE_WIDTH = 1.5;
const AREA_ALPHA = 0.2;
const DOT_RADIUS = 3;
// the muted text color (variables.scss: $muted-fg)
const MUTED = new Gdk.RGBA({ red: 196 / 255, green: 202 / 255, blue: 214 / 255, alpha: 0.7 });

export default class Graph extends Gtk.Widget {
    private values: number[] = []
    private second: number[] = []
    private max = 1
    // the sample under the pointer, counted back from the newest one
    private hovered: number | null = null

    // span: how many samples fit in its width, the older ones are left out
    constructor(props?: Partial<Gtk.Widget.ConstructorProps>, private span: number = HISTORY) {
        super(props);
    }

    // values from 0 to max; hidden samples (null) count as 0
    public setValues(values: Array<number | null>, max: number = 1, second: number[] = []) {
        this.values = values.slice(-this.span).map(value => value ?? 0);
        this.second = second.slice(-this.span);
        this.max = max;
        this.queue_draw();
    }

    // marks the sample under the pointer and reports it, null when the pointer leaves
    public watchPointer(onHover: (samplesAgo: number | null) => void) {
        const motion = new Gtk.EventControllerMotion();
        const hover = (x: number) => {
            const ago = Math.round((this.get_width() - x) / this.step());
            this.hovered = Math.min(this.values.length - 1, Math.max(0, ago));
            if (this.values.length === 0) this.hovered = null;
            this.queue_draw();
            onHover(this.hovered);
        };
        motion.connect("enter", (_c, x: number) => hover(x));
        motion.connect("motion", (_c, x: number) => hover(x));
        motion.connect("leave", () => {
            this.hovered = null;
            this.queue_draw();
            onHover(null);
        });
        this.add_controller(motion);
    }

    private step(): number {
        return this.get_width() / (this.span - 1);
    }

    private point(values: number[], index: number): [number, number] {
        const height = this.get_height() - LINE_WIDTH;
        const value = Math.min(1, Math.max(0, values[index] / this.max));
        return [
            this.get_width() - (values.length - 1 - index) * this.step(),
            LINE_WIDTH / 2 + height * (1 - value),
        ];
    }

    private path(values: number[], closed: boolean): Gsk.Path {
        const builder = Gsk.PathBuilder.new();
        values.forEach((_value, index) => {
            const [x, y] = this.point(values, index);
            if (index === 0) builder.move_to(x, y);
            else builder.line_to(x, y);
        });
        if (closed) {
            builder.line_to(this.get_width(), this.get_height());
            builder.line_to(this.point(values, 0)[0], this.get_height());
            builder.close();
        }
        return builder.to_path();
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        const width = this.get_width();
        const height = this.get_height();
        if (width <= 0 || height <= 0 || this.values.length < 2) return;
        const color = this.get_color();
        const area = color.copy();
        area.alpha = color.alpha * AREA_ALPHA;
        const stroke = Gsk.Stroke.new(LINE_WIDTH);
        stroke.set_line_join(Gsk.LineJoin.ROUND);

        snapshot.append_fill(this.path(this.values, true), Gsk.FillRule.WINDING, area);
        if (this.second.length > 1) snapshot.append_stroke(this.path(this.second, false), stroke, MUTED);
        snapshot.append_stroke(this.path(this.values, false), stroke, color);

        if (this.hovered === null) return;
        const [x, y] = this.point(this.values, Math.max(0, this.values.length - 1 - this.hovered));
        snapshot.append_color(MUTED, new Graphene.Rect().init(Math.min(width - 1, Math.max(0, x - 0.5)), 0, 1, height));
        const dot = Gsk.PathBuilder.new();
        dot.add_circle(new Graphene.Point({ x, y }), DOT_RADIUS);
        snapshot.append_fill(dot.to_path(), Gsk.FillRule.WINDING, color);
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorGraph", CssName: "graph" }, Graph);
