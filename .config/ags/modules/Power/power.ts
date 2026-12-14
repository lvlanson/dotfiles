// Confirmation for shutting down / restarting / logging out from the keyboard
// (`ags request power shutdown|reboot|logout`, bound in hypr/modules/keybinds.lua).
// A card like the polkit prompt on the focused monitor: Enter confirms,
// Escape or a click next to the card cancels.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import GLib from "gi://GLib?version=2.0";
import Graphene from "gi://Graphene?version=1.0";

export type PowerAction = "shutdown" | "reboot" | "logout";

const ACTIONS: Record<PowerAction, { icon: string, title: string, text: string, button: string, cmd: string }> = {
    shutdown: {
        icon: "󰐥",
        title: "Shut down?",
        text: "All open windows will be closed and the computer turns off.",
        button: "Shut down",
        cmd: "systemctl poweroff",
    },
    reboot: {
        icon: "󰜉",
        title: "Restart?",
        text: "All open windows will be closed and the computer restarts.",
        button: "Restart",
        cmd: "systemctl reboot",
    },
    logout: {
        icon: "󰍃",
        title: "Log out?",
        text: "All open windows will be closed and Hyprland quits.",
        button: "Log out",
        cmd: "command -v hyprshutdown >/dev/null 2>&1 && hyprshutdown || hyprctl dispatch 'hl.dsp.exit()'",
    },
};

let open: Astal.Window | null = null;

function focusedMonitor(): Gdk.Monitor | undefined {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0];
}

export function confirmPower(action: PowerAction) {
    // a second press while the card is open closes it
    if (open) {
        open.destroy();
        open = null;
        return;
    }
    const spec = ACTIONS[action];

    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 14,
        cssClasses: ["auth-card"],
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    const header = new Gtk.Box({ spacing: 12 });
    header.append(new Gtk.Label({ label: spec.icon, cssClasses: ["auth-icon"] }));
    header.append(new Gtk.Label({ label: spec.title, cssClasses: ["auth-title"], xalign: 0 }));
    card.append(header);
    card.append(new Gtk.Label({ label: spec.text, wrap: true, maxWidthChars: 40, xalign: 0, cssClasses: ["auth-message"] }));

    const buttons = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END });
    const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["auth-button"] });
    const confirm = new Gtk.Button({ label: spec.button, cssClasses: ["auth-button", "auth-button-primary"] });
    buttons.append(cancel);
    buttons.append(confirm);
    card.append(buttons);

    const backdrop = new Gtk.Box({ cssClasses: ["auth-backdrop"], hexpand: true, vexpand: true });
    card.set_hexpand(true);
    backdrop.append(card);

    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
    const window = new Astal.Window({
        name: "power-confirm",
        namespace: "power-confirm",
        layer: Astal.Layer.OVERLAY,
        exclusivity: Astal.Exclusivity.IGNORE,
        keymode: Astal.Keymode.EXCLUSIVE,
        anchor: TOP | BOTTOM | LEFT | RIGHT,
        gdkmonitor: focusedMonitor(),
        application: app,
    });
    window.set_child(backdrop);
    open = window;

    const close = () => {
        if (open === window) open = null;
        window.destroy();
    };
    const run = () => {
        close();
        execAsync(["bash", "-c", spec.cmd]).catch(err => print(`${action} failed:`, err));
    };
    cancel.connect("clicked", close);
    confirm.connect("clicked", run);

    const keys = new Gtk.EventControllerKey();
    keys.connect("key-pressed", (_controller, keyval) => {
        if (keyval === Gdk.KEY_Escape) {
            close();
            return true;
        }
        if (keyval === Gdk.KEY_Return || keyval === Gdk.KEY_KP_Enter) {
            run();
            return true;
        }
        return false;
    });
    window.add_controller(keys);

    // a click on the backdrop, next to the card, cancels
    const outside = new Gtk.GestureClick();
    outside.connect("pressed", (_gesture, _n, x, y) => {
        const bounds = card.compute_bounds(backdrop)[1];
        if (!bounds.contains_point(new Graphene.Point({ x, y }))) close();
    });
    backdrop.add_controller(outside);

    window.present();
    // Enter confirms, the confirm button has the focus so it shows which action runs
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        confirm.grab_focus();
        return GLib.SOURCE_REMOVE;
    });
}
