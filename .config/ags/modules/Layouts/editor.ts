// Layout editor, in the spirit of the Tiling Shell GNOME extension:
//   click            split the tile left | right at the cursor
//   shift + click    split it top / bottom
//   right click      remove the tile, its neighbour takes the space
//   drag a line      resize
// The numbers show the order in which windows fill the tiles.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import PangoCairo from "gi://PangoCairo?version=1.0";
import { CustomLayout, LayoutNode, newId, rects, removeLayout, saveLayout } from "./store";

const EDGE_GRAB = 8;      // px around a line that grab it
const MIN_RATIO = 0.05;
const GAP = 4;            // px between the tiles on the canvas

// the canvas is drawn with cairo, not CSS: keep these in step with
// ags/variables.scss ($tile-bg, $bg-hover-color, $highlight-color, $muted-fg)
type RGBA = [number, number, number, number];
const TILE: RGBA = [58 / 255, 58 / 255, 72 / 255, 1];
const TILE_HOVER: RGBA = [90 / 255, 90 / 255, 90 / 255, 0.9];
const HIGHLIGHT: RGBA = [183 / 255, 243 / 255, 255 / 255, 1];
const TEXT_MUTED: RGBA = [196 / 255, 202 / 255, 214 / 255, 0.8];

interface Line {
    node: LayoutNode
    // the area the split node covers, in canvas px
    x: number, y: number, w: number, h: number
}

function focusedMonitor(): Gdk.Monitor | undefined {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0];
}

function clone(node: LayoutNode): LayoutNode {
    return JSON.parse(JSON.stringify(node));
}

function roundedRect(cr: any, x: number, y: number, w: number, h: number, r: number) {
    r = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 3 * Math.PI / 2);
    cr.closePath();
}

let openEditor: Astal.Window | null = null;

// existing: edit that layout, otherwise start a new one
export function openLayoutEditor(existing: CustomLayout | null, onDone: () => void) {
    openEditor?.destroy();

    const monitor = focusedMonitor();
    const geometry = monitor?.get_geometry();
    const aspect = geometry ? geometry.width / geometry.height : 16 / 9;
    const canvasWidth = Math.round(Math.min((geometry?.width ?? 1600) * 0.6, 1400));
    const canvasHeight = Math.round(canvasWidth / aspect);

    let tree: LayoutNode = existing ? clone(existing.tree) : { split: "v", ratio: 0.5, a: {}, b: {} };
    let pointer: { x: number, y: number } | null = null;
    let shift = false;
    let dragging: Line | null = null;

    // ---- geometry of the tree on the canvas
    const leaves = (): Array<{ node: LayoutNode, x: number, y: number, w: number, h: number }> => {
        const out: Array<{ node: LayoutNode, x: number, y: number, w: number, h: number }> = [];
        const walk = (node: LayoutNode, x: number, y: number, w: number, h: number) => {
            if (!node.split || !node.a || !node.b) {
                out.push({ node, x, y, w, h });
                return;
            }
            const r = node.ratio ?? 0.5;
            if (node.split === "v") {
                walk(node.a, x, y, w * r, h);
                walk(node.b, x + w * r, y, w * (1 - r), h);
            } else {
                walk(node.a, x, y, w, h * r);
                walk(node.b, x, y + h * r, w, h * (1 - r));
            }
        };
        walk(tree, 0, 0, canvasWidth, canvasHeight);
        return out;
    };

    const lines = (): Array<Line> => {
        const out: Array<Line> = [];
        const walk = (node: LayoutNode, x: number, y: number, w: number, h: number) => {
            if (!node.split || !node.a || !node.b) return;
            out.push({ node, x, y, w, h });
            const r = node.ratio ?? 0.5;
            if (node.split === "v") {
                walk(node.a, x, y, w * r, h);
                walk(node.b, x + w * r, y, w * (1 - r), h);
            } else {
                walk(node.a, x, y, w, h * r);
                walk(node.b, x, y + h * r, w, h * (1 - r));
            }
        };
        walk(tree, 0, 0, canvasWidth, canvasHeight);
        return out;
    };

    const lineAt = (px: number, py: number): Line | null => {
        for (const line of lines()) {
            const r = line.node.ratio ?? 0.5;
            if (line.node.split === "v") {
                const lx = line.x + line.w * r;
                if (Math.abs(px - lx) <= EDGE_GRAB && py >= line.y && py <= line.y + line.h) return line;
            } else {
                const ly = line.y + line.h * r;
                if (Math.abs(py - ly) <= EDGE_GRAB && px >= line.x && px <= line.x + line.w) return line;
            }
        }
        return null;
    };

    const leafAt = (px: number, py: number) =>
        leaves().find(l => px >= l.x && px <= l.x + l.w && py >= l.y && py <= l.y + l.h) ?? null;

    // ---- editing
    const split = (px: number, py: number, direction: "v" | "h") => {
        const leaf = leafAt(px, py);
        if (!leaf) return;
        const ratio = direction === "v" ? (px - leaf.x) / leaf.w : (py - leaf.y) / leaf.h;
        if (ratio < MIN_RATIO || ratio > 1 - MIN_RATIO) return;
        Object.assign(leaf.node, { split: direction, ratio, a: {}, b: {} });
    };

    const remove = (px: number, py: number) => {
        const leaf = leafAt(px, py);
        if (!leaf || leaf.node === tree) return;
        // the parent is replaced by the other child
        const findParent = (node: LayoutNode): LayoutNode | null => {
            if (!node.split) return null;
            if (node.a === leaf.node || node.b === leaf.node) return node;
            return findParent(node.a!) ?? findParent(node.b!);
        };
        const parent = findParent(tree);
        if (!parent) return;
        const sibling = parent.a === leaf.node ? parent.b! : parent.a!;
        for (const key of ["split", "ratio", "a", "b"] as const) delete parent[key];
        Object.assign(parent, sibling);
    };

    // ---- drawing
    const canvas = new Gtk.DrawingArea({ cssClasses: ["ly-canvas"] });
    canvas.set_content_width(canvasWidth);
    canvas.set_content_height(canvasHeight);
    canvas.set_draw_func((_area, cr) => {
        const hoverLine = dragging ?? (pointer ? lineAt(pointer.x, pointer.y) : null);
        const hoverLeaf = !hoverLine && pointer ? leafAt(pointer.x, pointer.y) : null;

        leaves().forEach((leaf, index) => {
            const active = hoverLeaf?.node === leaf.node;
            cr.setSourceRGBA(...(active ? TILE_HOVER : TILE));
            roundedRect(cr, leaf.x + GAP / 2, leaf.y + GAP / 2, leaf.w - GAP, leaf.h - GAP, 10);
            cr.fill();

            // tile number in the middle
            const layout = PangoCairo.create_layout(cr);
            layout.set_font_description(Pango.FontDescription.from_string(`Adwaita Sans Bold ${Math.max(12, Math.min(40, leaf.h / 5))}px`));
            layout.set_text(String(index + 1), -1);
            const [, logical] = layout.get_pixel_extents();
            cr.setSourceRGBA(...TEXT_MUTED);
            cr.moveTo(leaf.x + (leaf.w - (logical?.width ?? 0)) / 2, leaf.y + (leaf.h - (logical?.height ?? 0)) / 2);
            PangoCairo.show_layout(cr, layout);
        });

        cr.setSourceRGBA(...HIGHLIGHT);
        if (hoverLine) {
            // the line that a drag moves
            const r = hoverLine.node.ratio ?? 0.5;
            cr.setLineWidth(4);
            if (hoverLine.node.split === "v") {
                const x = hoverLine.x + hoverLine.w * r;
                cr.moveTo(x, hoverLine.y + 6);
                cr.lineTo(x, hoverLine.y + hoverLine.h - 6);
            } else {
                const y = hoverLine.y + hoverLine.h * r;
                cr.moveTo(hoverLine.x + 6, y);
                cr.lineTo(hoverLine.x + hoverLine.w - 6, y);
            }
            cr.stroke();
        } else if (hoverLeaf && pointer) {
            // where a click would split
            cr.setLineWidth(2);
            cr.setDash([6, 4], 0);
            if (shift) {
                cr.moveTo(hoverLeaf.x + 8, pointer.y);
                cr.lineTo(hoverLeaf.x + hoverLeaf.w - 8, pointer.y);
            } else {
                cr.moveTo(pointer.x, hoverLeaf.y + 8);
                cr.lineTo(pointer.x, hoverLeaf.y + hoverLeaf.h - 8);
            }
            cr.stroke();
        }
        cr.$dispose();
    });

    const motion = new Gtk.EventControllerMotion();
    const track = (_c: Gtk.EventControllerMotion, x: number, y: number) => {
        pointer = { x, y };
        shift = (motion.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK) !== 0;
        const line = dragging ?? lineAt(x, y);
        canvas.set_cursor_from_name(line ? (line.node.split === "v" ? "col-resize" : "row-resize") : "crosshair");
        canvas.queue_draw();
    };
    motion.connect("enter", track);
    motion.connect("motion", track);
    motion.connect("leave", () => {
        pointer = null;
        canvas.queue_draw();
    });
    canvas.add_controller(motion);

    // one gesture for clicks and line drags: a press on a line drags it, anything else is a click
    const drag = new Gtk.GestureDrag({ button: 0 });
    let start = { x: 0, y: 0 };
    drag.connect("drag-begin", (_g, x, y) => {
        start = { x, y };
        dragging = drag.get_current_button() === 1 ? lineAt(x, y) : null;
    });
    drag.connect("drag-update", (_g, dx, dy) => {
        if (!dragging) return;
        const node = dragging.node;
        const ratio = node.split === "v"
            ? (start.x + dx - dragging.x) / dragging.w
            : (start.y + dy - dragging.y) / dragging.h;
        node.ratio = Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio));
        canvas.queue_draw();
    });
    drag.connect("drag-end", (_g, dx, dy) => {
        const wasDragging = dragging !== null;
        dragging = null;
        if (wasDragging || Math.hypot(dx, dy) > 4) {
            canvas.queue_draw();
            return;
        }
        const button = drag.get_current_button();
        const state = drag.get_current_event_state();
        if (button === 3) {
            remove(start.x, start.y);
        } else if (button === 1) {
            split(start.x, start.y, (state & Gdk.ModifierType.SHIFT_MASK) ? "h" : "v");
        }
        canvas.queue_draw();
    });
    canvas.add_controller(drag);

    // ---- card around the canvas
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 14,
        cssClasses: ["auth-card", "ly-editor"],
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    const header = new Gtk.Box({ spacing: 10 });
    header.append(new Gtk.Label({ label: "󰕰", cssClasses: ["auth-icon"] }));
    header.append(new Gtk.Label({ label: existing ? "Edit layout" : "New layout", cssClasses: ["auth-title"], xalign: 0 }));
    const nameEntry = new Gtk.Entry({
        text: existing?.name ?? "",
        placeholderText: "Name",
        hexpand: true,
        cssClasses: ["auth-entry", "ly-name"],
    });
    header.append(nameEntry);
    card.append(header);
    card.append(canvas);
    card.append(new Gtk.Label({
        label: "Click: split left | right   ·   Shift + click: split top / bottom   ·   Right click: remove   ·   Drag a line: resize",
        cssClasses: ["auth-action"],
        xalign: 0,
    }));

    const buttons = new Gtk.Box({ spacing: 8 });
    const errorLabel = new Gtk.Label({ cssClasses: ["auth-error"], hexpand: true, xalign: 0 });
    buttons.append(errorLabel);
    if (existing) {
        const deleteButton = new Gtk.Button({ label: "Delete", cssClasses: ["auth-button", "ly-delete"] });
        deleteButton.connect("clicked", async () => {
            close();
            await removeLayout(existing.id);
            onDone();
        });
        buttons.append(deleteButton);
    }
    const reset = new Gtk.Button({ label: "Reset", cssClasses: ["auth-button"] });
    reset.connect("clicked", () => {
        tree = existing ? clone(existing.tree) : { split: "v", ratio: 0.5, a: {}, b: {} };
        canvas.queue_draw();
    });
    const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["auth-button"] });
    const save = new Gtk.Button({ label: "Save", cssClasses: ["auth-button", "auth-button-primary"] });
    buttons.append(reset);
    buttons.append(cancel);
    buttons.append(save);
    card.append(buttons);

    const backdrop = new Gtk.Box({ cssClasses: ["auth-backdrop"], hexpand: true, vexpand: true });
    card.set_hexpand(true);
    backdrop.append(card);

    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
    const window = new Astal.Window({
        name: "layout-editor",
        namespace: "layout-editor",
        layer: Astal.Layer.OVERLAY,
        exclusivity: Astal.Exclusivity.IGNORE,
        keymode: Astal.Keymode.EXCLUSIVE,
        anchor: TOP | BOTTOM | LEFT | RIGHT,
        gdkmonitor: monitor,
        application: app,
    });
    window.set_child(backdrop);
    openEditor = window;

    const close = () => {
        if (openEditor === window) openEditor = null;
        window.destroy();
    };
    cancel.connect("clicked", close);
    const doSave = async () => {
        const name = nameEntry.get_text().trim();
        if (!name) {
            errorLabel.set_label("Give the layout a name");
            nameEntry.grab_focus();
            return;
        }
        close();
        await saveLayout({ id: existing?.id ?? newId(), name, tree });
        onDone();
    };
    save.connect("clicked", doSave);
    nameEntry.connect("activate", doSave);

    const keys = new Gtk.EventControllerKey();
    keys.connect("key-pressed", (_c, keyval) => {
        if (keyval === Gdk.KEY_Escape) {
            close();
            return true;
        }
        // shift changes the preview line right away
        if (keyval === Gdk.KEY_Shift_L || keyval === Gdk.KEY_Shift_R) {
            shift = true;
            canvas.queue_draw();
        }
        return false;
    });
    keys.connect("key-released", (_c, keyval) => {
        if (keyval === Gdk.KEY_Shift_L || keyval === Gdk.KEY_Shift_R) {
            shift = false;
            canvas.queue_draw();
        }
    });
    window.add_controller(keys);

    window.present();
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        nameEntry.grab_focus();
        return GLib.SOURCE_REMOVE;
    });
}

// `ags request layout-editor`: a new layout, or closes the open editor
export function toggleLayoutEditor() {
    if (openEditor) {
        openEditor.destroy();
        openEditor = null;
        return;
    }
    openLayoutEditor(null, () => {});
}
