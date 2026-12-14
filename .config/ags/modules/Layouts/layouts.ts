// Layout picker: bar island that opens a panel with the layouts per monitor
// (left to right). Picking one switches every workspace of that monitor right
// away and is remembered across restarts (set_monitor_layout in
// hypr/modules/monitors.lua, state in ~/.local/state/hypr/monitor-layouts).
// "Make main" picks the monitor for the bar and the notifications (mainMonitor.ts).
// Own layouts are drawn in the editor (editor.ts): "New layout", and a right
// click on one of them edits it.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import AstalHyprland from "gi://AstalHyprland";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import Island from "../island";
import { openLayoutEditor } from "./editor";
import { mainMonitorName, setMainMonitor } from "../mainMonitor";
import { CustomLayout, isCustom, loadLayouts, Rect, rects } from "./store";

const ICON = "󰕰";
const PER_ROW = 4;

// previews of the built-in layouts (6 zones / split as with five / three windows)
const BUILT_IN: Record<string, { label: string, tiles: Array<Rect> }> = {
    "lua:6_zones": {
        label: "6 zones",
        tiles: [[0, 0, 0.22, 0.5], [0, 0.5, 0.22, 0.5], [0.22, 0, 0.39, 1], [0.61, 0, 0.39, 0.5], [0.61, 0.5, 0.39, 0.5]],
    },
    "lua:split_33_67": { label: "Split", tiles: [[0, 0, 0.33, 1], [0.33, 0, 0.67, 0.5], [0.33, 0.5, 0.67, 0.5]] },
    "dwindle": { label: "Dwindle", tiles: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
    "monocle": { label: "Monocle", tiles: [[0, 0, 1, 1]] },
};

// small drawing of the tiles, dark on a lit-up tile
function previewWidget(tiles: Array<Rect>, active: boolean): Gtk.Widget {
    const width = 64, height = 36, gap = 2;
    const area = new Gtk.DrawingArea({ halign: Gtk.Align.CENTER });
    area.set_content_width(width);
    area.set_content_height(height);
    area.set_draw_func((_area, cr) => {
        if (active) {
            cr.setSourceRGBA(15 / 255, 26 / 255, 32 / 255, 0.55);
        } else {
            cr.setSourceRGBA(196 / 255, 202 / 255, 214 / 255, 0.35);
        }
        for (const [x, y, w, h] of tiles) {
            const px = x * width + gap / 2, py = y * height + gap / 2;
            const pw = w * width - gap, ph = h * height - gap;
            const r = Math.min(3, pw / 2, ph / 2);
            cr.newSubPath();
            cr.arc(px + pw - r, py + r, r, -Math.PI / 2, 0);
            cr.arc(px + pw - r, py + ph - r, r, 0, Math.PI / 2);
            cr.arc(px + r, py + ph - r, r, Math.PI / 2, Math.PI);
            cr.arc(px + r, py + r, r, Math.PI, 3 * Math.PI / 2);
            cr.closePath();
            cr.fill();
        }
        cr.$dispose();
    });
    return area;
}

let instance: Layouts | null = null;

// `ags request layouts`: opens / closes the panel
export function toggleLayouts() {
    const popover = instance?.panel;
    if (!popover) return;
    popover.get_visible() ? popover.popdown() : popover.popup();
}

export default class Layouts extends Island {
    private content: Gtk.Box
    private hypr = AstalHyprland.get_default()

    constructor() {
        super(ICON);
        this.islandLabel.set_margin_end(4);
        this.set_tooltip_text("Window layouts");
        this.popover!.set_halign(Gtk.Align.END);
        this.popoverBox!.add_css_class("qs-panel");

        const header = new Gtk.Box({ spacing: 6 });
        header.append(new Gtk.Label({ label: "Layouts", cssClasses: ["qs-title"], hexpand: true, xalign: 0 }));
        const add = new Gtk.Button({ label: "+  New layout", cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER });
        add.connect("clicked", () => {
            this.popover!.popdown();
            openLayoutEditor(null, () => {});
        });
        header.append(add);
        this.popoverBox!.append(header);

        this.content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14 });
        this.popoverBox!.append(this.content);

        this.popover!.connect("show", () => this.refresh());
        instance = this;
    }

    public get panel(): Gtk.Popover | null {
        return this.popover;
    }

    // asks Hyprland which layout every monitor has and rebuilds the panel
    private async refresh() {
        let answer = "";
        try {
            answer = (await execAsync(["hyprctl", "repl", "return monitor_layouts()"])).trim();
        } catch (err) {
            print("layouts: reading the monitor layouts failed:", err);
        }
        const [choicesPart, ...monitorParts] = answer.split(";");
        const choices = choicesPart?.startsWith("choices|") ? choicesPart.slice(8).split(",") : Object.keys(BUILT_IN);
        const current = new Map(monitorParts.map(part => part.split("|") as [string, string]));
        const main = current.get("main") ?? mainMonitorName();
        current.delete("main");
        const custom = new Map(loadLayouts().map(layout => [`lua:${layout.id}`, layout]));

        let child = this.content.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.content.remove(child);
            child = next;
        }

        const monitors = this.hypr.get_monitors().sort((a, b) => a.get_x() - b.get_x());
        if (monitors.length === 0 || current.size === 0) {
            this.content.append(new Gtk.Label({ label: "Hyprland didn't answer", cssClasses: ["qs-value"], xalign: 0 }));
            return;
        }
        for (const monitor of monitors) {
            this.content.append(this.monitorSection(monitor, choices, custom, current.get(monitor.get_name()) ?? "", monitor.get_name() === main, monitors.length > 1));
        }
        if (custom.size > 0) {
            this.content.append(new Gtk.Label({ label: "Right click on your own layouts to edit them", cssClasses: ["qs-value", "ly-hint"], xalign: 0 }));
        }
    }

    private monitorSection(monitor: AstalHyprland.Monitor, choices: Array<string>, custom: Map<string, CustomLayout>, active: string, isMain: boolean, several: boolean): Gtk.Box {
        const section = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        const title = new Gtk.Box({ spacing: 8 });
        title.append(new Gtk.Label({
            label: monitor.get_model() || monitor.get_name(),
            cssClasses: ["qs-section"],
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.END,
        }));
        title.append(new Gtk.Label({ label: monitor.get_name(), cssClasses: ["qs-section", "ly-output"], xalign: 0, hexpand: true }));
        // the main monitor has the bar and the notifications
        if (several || isMain) {
            const main = new Gtk.Button({
                label: isMain ? "󰓎  Main" : "󰓒  Make main",
                cssClasses: isMain ? ["qs-pill", "ly-main", "ly-main-on"] : ["qs-pill", "ly-main"],
                tooltipText: isMain ? "Has the bar and the notifications" : "Move the bar and the notifications here",
                valign: Gtk.Align.CENTER,
            });
            if (!isMain) {
                main.connect("clicked", async () => {
                    this.popover!.popdown();
                    await setMainMonitor(monitor.get_name());
                });
            }
            title.append(main);
        }
        section.append(title);

        const grid = new Gtk.Grid({ columnSpacing: 8, rowSpacing: 8, columnHomogeneous: true });
        choices.forEach((layout, index) => {
            const own = isCustom(layout) ? custom.get(layout) : undefined;
            const label = own?.name ?? BUILT_IN[layout]?.label ?? layout;
            const tiles = own ? rects(own.tree) : BUILT_IN[layout]?.tiles ?? [[0, 0, 1, 1]];

            const tile = new Gtk.Button({ cssClasses: ["qs-tile", "ly-tile"], hexpand: true });
            if (layout === active) tile.add_css_class("qs-tile-on");
            const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
            box.append(previewWidget(tiles, layout === active));
            box.append(new Gtk.Label({
                label,
                cssClasses: ["qs-tile-sub", "ly-label"],
                ellipsize: Pango.EllipsizeMode.END,
                maxWidthChars: 10,
            }));
            tile.set_child(box);
            tile.connect("clicked", () => this.pickLayout(monitor.get_name(), layout));

            if (own) {
                tile.set_tooltip_text(`${own.name}\nRight click: edit`);
                const edit = new Gtk.GestureClick({ button: 3 });
                edit.connect("pressed", () => {
                    this.popover!.popdown();
                    openLayoutEditor(own, () => {});
                });
                tile.add_controller(edit);
            }
            grid.attach(tile, index % PER_ROW, Math.floor(index / PER_ROW), 1, 1);
        });
        section.append(grid);
        return section;
    }

    private async pickLayout(output: string, layout: string) {
        try {
            await execAsync(["hyprctl", "eval", `set_monitor_layout('${output}', '${layout}')`]);
        } catch (err) {
            print("layouts: switching failed:", err);
        }
        this.refresh();
    }
}

GObject.registerClass({ GTypeName: "Layouts" }, Layouts);
