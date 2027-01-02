import AstalHyprland from "gi://AstalHyprland";
import GLib from "gi://GLib?version=2.0";
import Gtk from "gi://Gtk?version=4.0";
import GObject from "gnim/gobject";
import { execAsync } from "ags/process";
import IconLabel, { iconButton } from "../iconLabel";

type WorkspaceButton = Gtk.Button & { icon: IconLabel };

interface MonitorGroup {
    box: Gtk.Box;
    buttons: Map<number, WorkspaceButton>; // by workspace id
}

// shows the workspaces in use, one group per monitor (left to right),
// the focused workspace is a filled pill, the ones shown on the other monitors a grey one
export default class Workspaces extends Gtk.Box {
    private hypr: AstalHyprland.Hyprland = AstalHyprland.get_default();
    private handlers: Array<number> = [];
    private updateQueued: boolean = false;
    private groups = new Map<string, MonitorGroup>(); // by monitor name, left to right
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
            this.handlers.push(this.hypr.connect(signal, () => this.queueUpdate()));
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

        this.update();
    }

    private watchMonitors() {
        for (const monitor of this.hypr.get_monitors()) {
            if (!this.monitorHandlers.has(monitor)) {
                this.monitorHandlers.set(monitor,
                    monitor.connect("notify::active-workspace", () => this.queueUpdate()));
            }
        }
    }

    // several signals arrive per change, update once they are all handled
    private queueUpdate() {
        if (this.updateQueued) {
            return;
        }
        this.updateQueued = true;
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.updateQueued = false;
            this.update();
            return GLib.SOURCE_REMOVE;
        });
    }

    // one empty group per monitor, with separators in between
    private createGroups(names: string[]) {
        let child = this.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.remove(child);
            child = next;
        }
        this.groups.clear();

        names.forEach((name, index) => {
            if (index > 0) {
                this.append(new Gtk.Label({ label: "│", cssClasses: ["workspace-separator"] }));
            }
            const box = new Gtk.Box({
                cssClasses: ["workspace-group"], // spacing: workspaces.scss
                tooltipText: name,
            });
            this.append(box);
            this.groups.set(name, { box, buttons: new Map() });
        });
    }

    // changes the existing buttons instead of making new ones: the pill only
    // stretches and shrinks (transitions in workspaces.scss) on a button that stays
    private update() {
        // not hypr.focused_workspace: AstalHyprland looks that one up by name when the
        // focus moves to another monitor, and every monitor has workspaces named 1 .. 9
        const focusedId = this.hypr.get_focused_monitor()?.get_active_workspace()?.get_id();
        const monitors = this.hypr.get_monitors().sort((a, b) => a.get_x() - b.get_x());
        const workspaces = this.hypr.get_workspaces()
            .filter(ws => ws.get_id() > 0) // skip special workspaces
            .sort((a, b) => a.get_id() - b.get_id());

        const names = monitors.map(monitor => monitor.get_name());
        if (names.join("\n") !== [...this.groups.keys()].join("\n")) {
            this.createGroups(names);
        }

        for (const monitor of monitors) {
            const { box, buttons } = this.groups.get(monitor.get_name())!;
            const visibleId = monitor.get_active_workspace()?.get_id();
            const shown = workspaces.filter(ws =>
                ws.get_monitor()?.get_name() === monitor.get_name()
                && (ws.get_clients().length > 0 || ws.get_id() === visibleId));

            for (const [id, button] of buttons) {
                if (!shown.some(ws => ws.get_id() === id)) {
                    box.remove(button);
                    buttons.delete(id);
                }
            }

            let previous: Gtk.Widget | null = null;
            for (const ws of shown) {
                const id = ws.get_id();
                let button = buttons.get(id);
                if (!button) {
                    button = this.createButton(id);
                    buttons.set(id, button);
                    box.insert_child_after(button, previous);
                }
                // set per monitor by hypr/modules/monitors.lua (1 .. 9 on every monitor)
                button.icon.set_label(ws.get_name());
                button.set_css_classes(this.buttonClasses({
                    focused: id === focusedId,
                    visible: id === visibleId,
                    occupied: ws.get_clients().length > 0,
                }));
                previous = button;
            }
        }
    }

    private buttonClasses(state: { focused: boolean, visible: boolean, occupied: boolean }): string[] {
        const classes = ["workspace-button"];
        if (state.focused) {
            classes.push("workspace-focused");
        } else if (state.visible) {
            classes.push("workspace-visible");
        }
        if (!state.occupied) {
            classes.push("workspace-empty");
        }
        return classes;
    }

    private createButton(id: number): WorkspaceButton {
        // the number centred by what it draws: a "1" is narrow and off to one side of its box
        const button = iconButton("", { hasTooltip: true });
        // its windows, looked up when the pointer rests on it
        button.connect("query-tooltip", (_button, _x, _y, _keyboard, tooltip: Gtk.Tooltip) => {
            const clients = this.hypr.get_workspace(id)?.get_clients() ?? [];
            const lines = clients.map(client => {
                const title = client.get_title() || client.get_class() || "Window";
                return title.length > 60 ? `${title.slice(0, 59)}…` : title;
            });
            tooltip.set_text(lines.length > 0 ? lines.join("\n") : "Empty");
            return true;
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
