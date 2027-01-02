// The pieces every panel and window is made of: section labels, emptying a
// box, and the full-screen window with a card in its middle (password prompt,
// power confirmation, settings, keybinds, layout editor).
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";

// the monitor with the keyboard focus
export function focusedMonitor(): Gdk.Monitor | null {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0] ?? null;
}

// the caption above a list
export function sectionLabel(text: string, props?: Partial<Gtk.Label.ConstructorProps>): Gtk.Label {
    return new Gtk.Label({ label: text, xalign: 0, cssClasses: ["qs-section"], ...props });
}

export function clearBox(box: Gtk.Box) {
    for (let child = box.get_first_child(); child; child = box.get_first_child()) box.remove(child);
}

export function toggleClass(widget: Gtk.Widget, name: string, on: boolean) {
    if (on) widget.add_css_class(name);
    else widget.remove_css_class(name);
}

export interface Modal {
    window: Astal.Window
    close: () => void
}

// shows the card over a dimmed screen with the keyboard focus. Escape closes
// it, and so does a click next to the card unless clickOutside is false.
// onKey sees the other keys first, true: handled
export function showModal(name: string, card: Gtk.Widget, options: {
    onClose?: () => void
    onKey?: (keyval: number) => boolean
    onKeyReleased?: (keyval: number) => void
    clickOutside?: boolean
    monitor?: Gdk.Monitor | null
} = {}): Modal {
    const backdrop = new Gtk.Box({ cssClasses: ["auth-backdrop"], hexpand: true, vexpand: true });
    card.set_halign(Gtk.Align.CENTER);
    card.set_valign(Gtk.Align.CENTER);
    card.set_hexpand(true);
    backdrop.append(card);

    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
    const window = new Astal.Window({
        name,
        namespace: name,
        layer: Astal.Layer.OVERLAY,
        exclusivity: Astal.Exclusivity.IGNORE,
        keymode: Astal.Keymode.EXCLUSIVE,
        anchor: TOP | BOTTOM | LEFT | RIGHT,
        gdkmonitor: options.monitor ?? focusedMonitor()!,
        application: app,
    });
    window.set_child(backdrop);

    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        window.destroy();
        options.onClose?.();
    };

    const keys = new Gtk.EventControllerKey();
    keys.connect("key-pressed", (_controller, keyval) => {
        if (keyval === Gdk.KEY_Escape) {
            close();
            return true;
        }
        return options.onKey?.(keyval) ?? false;
    });
    if (options.onKeyReleased) keys.connect("key-released", (_controller, keyval) => options.onKeyReleased!(keyval));
    window.add_controller(keys);

    if (options.clickOutside !== false) {
        const outside = new Gtk.GestureClick();
        outside.connect("pressed", (_gesture, _n, x, y) => {
            if (backdrop.pick(x, y, Gtk.PickFlags.DEFAULT) === backdrop) close();
        });
        backdrop.add_controller(outside);
    }

    window.present();
    return { window, close };
}
