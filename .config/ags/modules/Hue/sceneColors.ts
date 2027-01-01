import Gdk from "gi://Gdk?version=4.0";
import GObject from "gi://GObject?version=2.0";
import Graphene from "gi://Graphene?version=1.0";
import Gsk from "gi://Gsk?version=4.0";
import Gtk from "gi://Gtk?version=4.0";
import { HueColorSource, HueSceneResponse } from "./model/hueModel";

const STRIP_HEIGHT = 6;

type Rgb = [number, number, number];

function toCss(rgb: Rgb): string {
    // only the hue matters, not how bright the lamp is: the strongest channel at full
    const max = Math.max(...rgb, 1e-6);
    return `rgb(${rgb.map(channel => Math.round(255 * Math.max(0, channel) / max)).join(",")})`;
}

// CIE xy, the color space of the lamps, to sRGB
function xyToCss(x: number, y: number): string {
    const X = x / Math.max(y, 1e-6);
    const Z = (1 - x - y) / Math.max(y, 1e-6);
    const linear: Rgb = [
        3.2406 * X - 1.5372 - 0.4986 * Z,
        -0.9689 * X + 1.8758 + 0.0415 * Z,
        0.0557 * X - 0.2040 + 1.0570 * Z,
    ];
    const max = Math.max(...linear, 1e-6);
    return toCss(linear.map(channel => {
        const value = Math.max(0, channel) / max;
        return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
    }) as Rgb);
}

// color temperature to sRGB, Tanner Helland's approximation of a black body
function mirekToCss(mirek: number): string {
    const t = 1e6 / mirek / 100;
    const clamp = (value: number) => Math.min(255, Math.max(0, value));
    return toCss([
        t <= 66 ? 255 : clamp(329.7 * (t - 60) ** -0.1332),
        clamp(t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755),
        t >= 66 ? 255 : t <= 19 ? 0 : clamp(138.52 * Math.log(t - 10) - 305.04),
    ]);
}

function cssColors(sources: HueColorSource[]): string[] {
    const colors = sources.flatMap(source => {
        if (source.gradient?.points?.length) return source.gradient.points.map(({ color }) => xyToCss(color.xy.x, color.xy.y));
        if (source.color?.xy) return [xyToCss(source.color.xy.x, source.color.xy.y)];
        if (source.color_temperature?.mirek) return [mirekToCss(source.color_temperature.mirek)];
        return [];
    });
    return [...new Set(colors)];
}

// the colors of a scene: its palette, its white, or else what it sets the lamps to
export function sceneColors(scene: HueSceneResponse["data"][number]): string[] {
    const candidates = [
        scene.palette?.color ?? [],
        scene.palette?.color_temperature ?? [],
        scene.actions?.map(({ action }) => action) ?? [],
    ];
    return candidates.map(cssColors).find(colors => colors.length > 0) ?? [];
}

// a rounded strip fading through the colors of a scene
export class ColorStrip extends Gtk.Widget {
    private colors: Gdk.RGBA[]

    constructor(colors: string[]) {
        super({ heightRequest: STRIP_HEIGHT, hexpand: true });
        this.colors = colors.map(css => {
            const color = new Gdk.RGBA();
            color.parse(css);
            return color;
        });
    }

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
        const width = this.get_width();
        const height = this.get_height();
        if (width <= 0 || height <= 0 || this.colors.length === 0) return;
        const bounds = new Graphene.Rect().init(0, 0, width, height);
        const rounded = new Gsk.RoundedRect();
        rounded.init_from_rect(bounds, height / 2);
        snapshot.push_rounded_clip(rounded);
        if (this.colors.length === 1) {
            snapshot.append_color(this.colors[0], bounds);
        } else {
            const stops = this.colors.map((color, i) =>
                new Gsk.ColorStop({ offset: i / (this.colors.length - 1), color }));
            snapshot.append_linear_gradient(bounds,
                new Graphene.Point({ x: 0, y: 0 }), new Graphene.Point({ x: width, y: 0 }), stops);
        }
        snapshot.pop();
    }
}

GObject.registerClass({ GTypeName: "HueColorStrip" }, ColorStrip);
