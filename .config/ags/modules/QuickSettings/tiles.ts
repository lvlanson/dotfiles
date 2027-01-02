// The tiles of quick settings. Connections (Wi-Fi, VPN, Bluetooth, lights) are
// large: they have a name to show and a page to open. Plain switches are small.
// Which ones are shown, and in which order, is picked with the pencil in the
// panel: a click shows or hides a tile, dragging sorts them (settings: tiles).
import { Gdk, Gtk } from "ags/gtk4";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import { iconButton } from "../iconLabel";
import IconLabel from "../iconLabel";
import { getSettings, updateSettings } from "../Settings/store";
import { toggleClass } from "../ui";
import TileGrid from "./tileGrid";

// half: switched on, but nothing is connected
export type TileState = "off" | "half" | "on";

export interface Tile {
    id: string
    large: boolean
    widget: Gtk.Widget
    // shown while the tiles are being picked
    glyph: string
}

// icon, title and state line. A click opens its page, the round icon (or a
// right click anywhere) switches it on or off
export class LargeTile implements Tile {
    public large = true
    public widget: Gtk.Overlay
    private button: Gtk.Button
    private toggle: Gtk.Button
    private sub: Gtk.Label

    constructor(public id: string, public glyph: string, private title: string, onOpen: () => void, onToggle: () => void) {
        this.button = new Gtk.Button({ cssClasses: ["qs-tile"], hexpand: true });
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 });
        // the icon button lies over this row, which keeps its height free
        box.append(new Gtk.Label({ label: "›", halign: Gtk.Align.END, cssClasses: ["qs-chevron", "qs-tile-top"] }));
        this.sub = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["qs-tile-sub"] });
        box.append(new Gtk.Label({ label: title, xalign: 0, cssClasses: ["qs-tile-title"] }));
        box.append(this.sub);
        this.button.set_child(box);
        this.button.connect("clicked", onOpen);

        // on top of the tile, not inside it: a button in a button would share its clicks and hover
        this.toggle = iconButton(glyph, { cssClasses: ["qs-tile-toggle"], halign: Gtk.Align.START, valign: Gtk.Align.START });
        this.toggle.connect("clicked", onToggle);

        this.widget = new Gtk.Overlay({ hexpand: true });
        this.widget.set_child(this.button);
        this.widget.add_overlay(this.toggle);
        const rightClick = new Gtk.GestureClick({ button: 3 });
        rightClick.connect("pressed", onToggle);
        this.widget.add_controller(rightClick);
    }

    public update(state: TileState, sub: string) {
        this.sub.set_label(sub);
        this.sub.set_tooltip_text(sub);
        this.toggle.set_tooltip_text(`Switch ${this.title} ${state === "off" ? "on" : "off"}`);
        toggleClass(this.widget, "qs-lit", state === "on");
        toggleClass(this.widget, "qs-half", state === "half");
        toggleClass(this.button, "qs-tile-on", state === "on");
    }
}

// an icon with its name below, one click does it
export class SmallTile implements Tile {
    public large = false
    public widget: Gtk.Button
    private icon: IconLabel
    private label: Gtk.Label

    constructor(public id: string, public glyph: string, title: string, onClick: () => void) {
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.icon = new IconLabel(glyph, { cssClasses: ["qs-small-icon"] });
        this.label = new Gtk.Label({ label: title, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["qs-small-title"] });
        box.append(this.icon);
        box.append(this.label);
        this.widget = new Gtk.Button({ child: box, cssClasses: ["qs-tile", "qs-tile-small"], hexpand: true });
        this.widget.connect("clicked", onClick);
    }

    public update(on: boolean, tooltip: string, icon?: string, title?: string) {
        this.widget.set_tooltip_text(tooltip);
        if (icon) this.icon.set_label(icon);
        if (title) this.label.set_label(title);
        toggleClass(this.widget, "qs-tile-on", on);
    }
}

// a tile while the tiles are being picked, drawn like a small one: it shows or hides on a click and can be dragged
class EditTile extends Gtk.Button {
    constructor(tile: Tile, shown: boolean, onClick: () => void, onDrop: (dragged: string) => void) {
        super({ cssClasses: shown ? ["qs-edit", "qs-edit-on"] : ["qs-edit"], hexpand: true });
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        box.append(new IconLabel(tile.glyph, { cssClasses: ["qs-small-icon"] }));
        box.append(new Gtk.Label({ label: TILE_NAMES[tile.id] ?? tile.id, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["qs-small-title"] }));
        const overlay = new Gtk.Overlay({ child: box });
        overlay.add_overlay(new IconLabel(shown ? "\u{F0208}" : "\u{F0209}", { halign: Gtk.Align.END, valign: Gtk.Align.START, cssClasses: ["qs-edit-eye"] }));
        this.set_child(overlay);
        this.set_tooltip_text(shown ? "Click to hide, drag to move" : "Click to show");
        this.connect("clicked", onClick);

        const drag = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE });
        drag.connect("prepare", () => {
            const value = new GObject.Value();
            value.init(GObject.TYPE_STRING);
            value.set_string(tile.id);
            return Gdk.ContentProvider.new_for_value(value);
        });
        drag.connect("drag-begin", source => source.set_icon(new Gtk.WidgetPaintable({ widget: this }), 20, 12));
        this.add_controller(drag);
        const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
        drop.connect("drop", (_target, value) => {
            onDrop(String(value));
            return true;
        });
        drop.connect("enter", () => {
            this.add_css_class("qs-edit-over");
            return Gdk.DragAction.MOVE;
        });
        drop.connect("leave", () => this.remove_css_class("qs-edit-over"));
        this.add_controller(drop);
    }
}

GObject.registerClass({ GTypeName: "QsEditTile" }, EditTile);

export const TILE_NAMES: Record<string, string> = {
    wifi: "Wi-Fi", vpn: "VPN", bluetooth: "Bluetooth", lights: "Lights",
    caffeine: "Caffeine", dnd: "Quiet", night: "Night light",
    power: "Power", screenshot: "Screenshot", visualizer: "Visualizer",
    game: "Game mode", record: "Record",
};

// the large tiles above the small ones
export class Tiles extends Gtk.Box {
    private large = new TileGrid()
    private small = new TileGrid()
    private editing = false

    constructor(private tiles: Tile[]) {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        this.append(this.large);
        this.append(this.small);
        this.arrange();
    }

    public setEditing(editing: boolean) {
        if (editing === this.editing) return;
        this.editing = editing;
        this.arrange();
    }

    // the picked ones in their order, then (while picking) the hidden ones
    private sorted(large: boolean): Tile[] {
        const order = getSettings().tiles;
        const rank = (tile: Tile) => order.includes(tile.id) ? order.indexOf(tile.id) : order.length + this.tiles.indexOf(tile);
        return this.tiles
            .filter(tile => tile.large === large && (this.editing || order.includes(tile.id)))
            .sort((a, b) => rank(a) - rank(b));
    }

    public arrange() {
        const shown = getSettings().tiles;
        for (const [grid, large] of [[this.large, true], [this.small, false]] as const) {
            const tiles = this.sorted(large);
            grid.setTiles(this.editing
                ? tiles.map(tile => new EditTile(tile, shown.includes(tile.id), () => this.toggle(tile.id), dragged => this.move(dragged, tile.id)))
                : tiles.map(tile => tile.widget), large && !this.editing ? 3 : 4);
        }
        this.set_visible(this.large.get_visible() || this.small.get_visible());
    }

    private toggle(id: string) {
        const shown = getSettings().tiles;
        updateSettings({ tiles: shown.includes(id) ? shown.filter(other => other !== id) : [...shown, id] });
    }

    // puts the dragged tile in the place of the other one, large and small don't mix
    private move(dragged: string, target: string) {
        const kind = (id: string) => this.tiles.find(tile => tile.id === id)?.large;
        if (dragged === target || kind(dragged) === undefined || kind(dragged) !== kind(target)) return;
        const shown = getSettings().tiles;
        const from = shown.indexOf(dragged), to = shown.indexOf(target);
        const order = shown.filter(id => id !== dragged);
        // dragged to the right: behind the other one, to the left: before it
        const at = to < 0 ? order.length : order.indexOf(target) + (from >= 0 && from < to ? 1 : 0);
        order.splice(at, 0, dragged);
        updateSettings({ tiles: order });
    }
}

GObject.registerClass({ GTypeName: "QsTiles" }, Tiles);
