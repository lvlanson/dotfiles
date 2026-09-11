import { Gtk } from "ags/gtk4";
import GLib from "gi://GLib?version=2.0";
import Vte from "gi://Vte?version=3.91";
import GObject from "gnim/gobject";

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

        this.popover.set_child(this.terminal);
        this.popover.set_parent(this);

        const gesture = new Gtk.GestureClick();
        gesture.connect("pressed", () => {
            if (this.popover) {
                this.popover.popup();
            }
        });
        this.add_controller(gesture);
        this.connect("map", () => {
            this.grab_focus();
        });

        const keyController = new Gtk.EventControllerKey();
        keyController.connect("key-pressed", (_, keyval, keycode, state) => {
            return true;
        });
    }
}

GObject.registerClass({ GTypeName: "SystemMonitor" }, SystemMonitor);
