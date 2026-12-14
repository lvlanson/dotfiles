import AstalHyprland from "gi://AstalHyprland";
import GLib from "gi://GLib?version=2.0";
import Gtk from "gi://Gtk?version=4.0";
import GObject from "gnim/gobject";
import { execAsync } from "ags/process";
import { iconButton } from "../iconLabel";

// shows the workspaces in use, one group per monitor (left to right),
// the focused workspace glows, the ones shown on the other monitors are highlighted
export default class Workspaces extends Gtk.Box {
    private hypr: AstalHyprland.Hyprland = AstalHyprland.get_default();
    private handlers: Array<number> = [];
    private rebuildQueued: boolean = false;
    private monitorHandlers = new Map<AstalHyprland.Monitor, number>();

    constructor() {
        super({
            cssClasses: ["workspaces"], // spacing: workspaces.scss
        });

        const signals = [
            "workspace-added",
            "workspace-removed",
            "client-added",
            "client-removed",
            "client-moved",
            "monitor-added",
            "monitor-removed",
            "notify::focused-monitor",
        ];
        for (const signal of signals) {
            this.handlers.push(this.hypr.connect(signal, () => this.queueRebuild()));
        }
        // each monitor's active workspace, also for monitors plugged in later
        this.handlers.push(this.hypr.connect("monitor-added", () => this.watchMonitors()));
        this.watchMonitors();
        this.connect("destroy", () => {
            for (const id of this.handlers) {
                this.hypr.disconnect(id);
            }
            for (const [monitor, id] of this.monitorHandlers) {
                monitor.disconnect(id);
            }
        });

        this.rebuild();
    }

    private watchMonitors() {
        for (const monitor of this.hypr.get_monitors()) {
            if (!this.monitorHandlers.has(monitor)) {
                this.monitorHandlers.set(monitor,
                    monitor.connect("notify::active-workspace", () => this.queueRebuild()));
            }
        }
    }

    // several signals arrive per change, rebuild once they are all handled
    private queueRebuild() {
        if (this.rebuildQueued) {
            return;
        }
        this.rebuildQueued = true;
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.rebuildQueued = false;
            this.rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    private rebuild() {
        let child = this.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.remove(child);
            child = next;
        }

        // not hypr.focused_workspace: AstalHyprland looks that one up by name when the
        // focus moves to another monitor, and every monitor has workspaces named 1 .. 9
        const focusedId = this.hypr.get_focused_monitor()?.get_active_workspace()?.get_id();
        const monitors = this.hypr.get_monitors().sort((a, b) => a.get_x() - b.get_x());
        const workspaces = this.hypr.get_workspaces()
            .filter(ws => ws.get_id() > 0) // skip special workspaces
            .sort((a, b) => a.get_id() - b.get_id());

        monitors.forEach((monitor, index) => {
            const visibleId = monitor.get_active_workspace()?.get_id();
            const group = new Gtk.Box({
                cssClasses: ["workspace-group"], // spacing: workspaces.scss
                tooltipText: monitor.get_name(),
            });

            for (const ws of workspaces) {
                if (ws.get_monitor()?.get_name() !== monitor.get_name()) {
                    continue;
                }
                const id = ws.get_id();
                const occupied = ws.get_clients().length > 0;
                if (!occupied && id !== visibleId) {
                    continue;
                }
                group.append(this.createButton(id, ws.get_name(), {
                    focused: id === focusedId,
                    visible: id === visibleId,
                    occupied,
                }));
            }

            if (index > 0) {
                this.append(new Gtk.Label({ label: "│", cssClasses: ["workspace-separator"] }));
            }
            this.append(group);
        });
    }

    // name: set per monitor by hypr/modules/monitors.lua (1 .. 9 on every monitor)
    private createButton(id: number, name: string, state: { focused: boolean, visible: boolean, occupied: boolean }): Gtk.Button {
        const classes = ["workspace-button"];
        if (state.focused) {
            classes.push("workspace-focused");
        } else if (state.visible) {
            classes.push("workspace-visible");
        }
        if (!state.occupied) {
            classes.push("workspace-empty");
        }

        // the number centred by what it draws: a "1" is narrow and off to one side of its box
        const button = iconButton(name, {
            cssClasses: classes,
            tooltipText: `Workspace ${id}`,
        });
        // only switches the workspace: focus and cursor stay where they are
        // (show_workspace: hypr/modules/monitors.lua)
        button.connect("clicked", () => {
            execAsync(["hyprctl", "eval", `show_workspace(${id})`])
                .catch(err => print("showing workspace", id, "failed:", err));
        });
        return button;
    }
}

GObject.registerClass({ GTypeName: "Workspaces" }, Workspaces);
