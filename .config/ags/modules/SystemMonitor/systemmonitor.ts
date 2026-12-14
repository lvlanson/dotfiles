import { Gtk } from "ags/gtk4";
import GL from "gi://GL?version=1.0";
import GLib from "gi://GLib?version=2.0";
import Gtk4LayerShell from "gi://Gtk4LayerShell?version=1.0";
import Vte from "gi://Vte?version=3.91";
import GObject from "gnim/gobject";


const STOP_AFTER_SECONDS = 60;

export default class SystemMonitor extends Gtk.Box {
    private popover: Gtk.Popover = new Gtk.Popover({ hasArrow: false })
    private terminal: Vte.Terminal
    private childPid: number = 0
    private stopTimer: number = 0

    constructor() {
        super({
            cssClasses: ["hoverable"],
            focusable: true,
            canFocus: true,
        });
        const islandLabel = new Gtk.Label({ label: "", marginEnd: 4 });
        this.append(islandLabel);

        // btm only runs while the monitor is in use: started when the popover opens,
        // stopped a while after it closed (reopening soon keeps the graphs)
        this.terminal = new Vte.Terminal();
        this.terminal.set_size_request(800, 600);
        this.terminal.connect("child-exited", () => {
            this.childPid = 0;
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
            this.cancelStop();
            this.startBtm();
        });
        this.popover.connect("closed", () => {
            this.cancelStop();
            this.stopTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, STOP_AFTER_SECONDS, () => {
                this.stopTimer = 0;
                this.stopBtm();
                return GLib.SOURCE_REMOVE;
            });
        });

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

    private startBtm() {
        if (this.childPid) return;
        this.terminal.reset(true, true);
        this.terminal.spawn_async(
            Vte.PtyFlags.DEFAULT, null, ["btm"], null, GLib.SpawnFlags.SEARCH_PATH,
            null, -1, null,
            (_terminal, pid, error) => {
                if (error) {
                    printerr("system monitor: starting btm failed:", error.message);
                } else {
                    this.childPid = pid;
                }
            },
        );
    }

    private stopBtm() {
        if (this.childPid) {
            GLib.spawn_command_line_async(`kill ${this.childPid}`);
            this.childPid = 0;
        }
    }

    private cancelStop() {
        if (this.stopTimer) {
            GLib.source_remove(this.stopTimer);
            this.stopTimer = 0;
        }
    }
}

GObject.registerClass({ GTypeName: "SystemMonitor" }, SystemMonitor);
