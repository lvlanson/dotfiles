import { Gtk } from "ags/gtk4";
import GL from "gi://GL?version=1.0";
import GLib from "gi://GLib?version=2.0";
import Gtk4LayerShell from "gi://Gtk4LayerShell?version=1.0";
import Vte from "gi://Vte?version=3.91";
import GObject from "gnim/gobject";
"gi://Vte"

export default class SystemMonitor extends Gtk.Box {
    private popover: Gtk.Popover = new Gtk.Popover({ hasArrow: false })
    private terminal: Vte.Terminal

    constructor() {
        super({
            cssClasses: ["hoverable"],
            focusable: true,
            canFocus: true,
        });
        const islandLabel = new Gtk.Label({ label: "", marginEnd: 4 });
        this.append(islandLabel);

        this.terminal = new Vte.Terminal();
        this.terminal.set_size_request(800, 600);
        this.terminal.spawn_async(
            Vte.PtyFlags.DEFAULT,
            null,
            ["btm"],
            null,
            GLib.SpawnFlags.DEFAULT,
            null,
            -1,
            null,
            null
        );
        this.terminal.connect("child-exited", () => {
            this.terminal.spawn_async(
                Vte.PtyFlags.DEFAULT,
                null,
                ["btm"],
                null,
                GLib.SpawnFlags.DEFAULT,
                null,
                -1,
                null,
                null
            )
        });

        this.popover.set_child(this.terminal);
        this.popover.set_parent(this);

        const gesture = new Gtk.GestureClick();
        gesture.connect("pressed", () => {
            if (this.popover) {
                this.popover.popup();
            }
        });
        this.add_controller(gesture);

        this.popover.connect("show", () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.terminal.grab_focus();
                return GLib.SOURCE_REMOVE;
            });
        });

        this.popover.connect("show", () => {
            const win = this.get_root() as Gtk.Window;
            Gtk4LayerShell.set_keyboard_mode(win, Gtk4LayerShell.KeyboardMode.ON_DEMAND);
        });

        this.popover.connect("closed", () => {
            const win = this.get_root() as Gtk.Window;
            Gtk4LayerShell.set_keyboard_mode(win, Gtk4LayerShell.KeyboardMode.NONE);
        });

        const keyController = new Gtk.EventControllerKey();
        keyController.connect("key-pressed", (_, keyval, keycode, state) => {
            const ESC_KEY = 65307
            if (keyval === ESC_KEY) {
                this.popover.hide();
            }
        });
        this.terminal.add_controller(keyController);
    }
}

GObject.registerClass({ GTypeName: "SystemMonitor" }, SystemMonitor);
