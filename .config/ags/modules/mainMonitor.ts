// The main monitor: it has the bar and the notifications. It is picked in the
// layout panel and stored by Hyprland by its description (make, model,
// serial), so it doesn't depend on the connector name (hypr/modules/monitors.lua).
// Without a pick, or while the picked one is unplugged: a laptop's own screen,
// else the leftmost monitor.
import app from "ags/gtk4/app";
import { createState } from "ags";
import { exec, execAsync } from "ags/process";
import { timeout } from "ags/time";
import Gdk from "gi://Gdk?version=4.0";

let mainName = "";
const [mainMonitor, setMainMonitorState] = createState<Gdk.Monitor | null>(null);

// the bar follows this
export { mainMonitor };

function findMonitor(): Gdk.Monitor | null {
    const monitors = app.get_monitors();
    return monitors.find(monitor => monitor.get_connector() === mainName) ?? monitors[0] ?? null;
}

// connector name of the main monitor, "" until Hyprland answered
export function mainMonitorName(): string {
    return mainName;
}

export function getMainMonitor(): Gdk.Monitor | null {
    return findMonitor();
}

export async function refreshMainMonitor() {
    try {
        mainName = (await execAsync(["hyprctl", "repl", "return main_monitor_name()"])).trim();
    } catch (err) {
        print("main monitor: asking Hyprland failed:", err);
    }
    const monitor = findMonitor();
    if (monitor !== mainMonitor.get()) setMainMonitorState(monitor);
}

export async function setMainMonitor(connector: string) {
    try {
        await execAsync(["hyprctl", "eval", `set_main_monitor('${connector}')`]);
    } catch (err) {
        print("main monitor: switching failed:", err);
    }
    await refreshMainMonitor();
}

// asks Hyprland right away, so the bar can be placed on the first try
export function startMainMonitor() {
    try {
        mainName = exec(["hyprctl", "repl", "return main_monitor_name()"]).trim();
    } catch (err) {
        print("main monitor: asking Hyprland failed:", err);
    }
    setMainMonitorState(findMonitor());
    // plugged in or out: Hyprland needs a moment to place the monitor
    app.connect("notify::monitors", () => {
        refreshMainMonitor();
        timeout(1000, () => refreshMainMonitor());
    });
}
