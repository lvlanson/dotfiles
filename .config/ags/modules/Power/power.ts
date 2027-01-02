// Confirmation for shutting down / restarting / logging out from the keyboard
// (`ags request power shutdown|reboot|logout`, bound in hypr/modules/keybinds.lua).
// A card like the polkit prompt on the focused monitor: Enter confirms,
// Escape or a click next to the card cancels.
import { Gdk, Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import GLib from "gi://GLib?version=2.0";
import { Modal, showModal } from "../ui";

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

let open: Modal | null = null;

export function confirmPower(action: PowerAction) {
    // a second press while the card is open closes it
    if (open) {
        open.close();
        return;
    }
    const spec = ACTIONS[action];

    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 16,
        cssClasses: ["auth-card"],
    });
    const header = new Gtk.Box({ spacing: 12 });
    header.append(new Gtk.Label({ label: spec.icon, cssClasses: ["auth-icon"] }));
    header.append(new Gtk.Label({ label: spec.title, cssClasses: ["auth-title"], xalign: 0 }));
    card.append(header);
    card.append(new Gtk.Label({ label: spec.text, wrap: true, maxWidthChars: 40, xalign: 0, cssClasses: ["auth-message"] }));

    const buttons = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END });
    const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["auth-button"] });
    const confirm = new Gtk.Button({ label: spec.button, cssClasses: ["auth-button", "auth-button-danger"] });
    buttons.append(cancel);
    buttons.append(confirm);
    card.append(buttons);

    const run = () => {
        modal.close();
        execAsync(["bash", "-c", spec.cmd]).catch(err => print(`${action} failed:`, err));
    };
    const modal = showModal("power-confirm", card, {
        onClose: () => { open = null; },
        onKey: keyval => {
            // on Cancel, reached with Tab, Enter cancels
            if ((keyval !== Gdk.KEY_Return && keyval !== Gdk.KEY_KP_Enter) || cancel.has_focus) return false;
            run();
            return true;
        },
    });
    open = modal;
    cancel.connect("clicked", modal.close);
    confirm.connect("clicked", run);

    // Enter confirms, the confirm button has the focus so it shows which action runs
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        confirm.grab_focus();
        return GLib.SOURCE_REMOVE;
    });
}
