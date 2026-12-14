import { createBinding, For, This } from "ags"
import app from "ags/gtk4/app"
import style from "./bar.scss"
import Bar from "./NewBar"
import OsdWindow from "./modules/OSD/osd"
import DimWindow from "./modules/Dim/dim"
import { startPolkitAgent } from "./modules/Polkit/polkit"
import { toggleKeybinds } from "./modules/Keybinds/keybinds"
import { startNotifications } from "./modules/Notifications/notifications"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
const TARGET_MONITOR = "HDMI-A-1"

// OSD and dim overlay for every monitor. Monitors come and go (a screen that
// sleeps or a TV that is switched off counts as unplugged and comes back as a
// new monitor), so the windows follow app.monitors instead of being made once.
interface MonitorWindows {
  osd: InstanceType<typeof OsdWindow>
  dim: InstanceType<typeof DimWindow>
}
const monitorWindows = new Map<Gdk.Monitor, MonitorWindows>()
let dimmed = false

function syncMonitorWindows() {
  const monitors = app.monitors
  for (const [monitor, windows] of monitorWindows) {
    if (!monitors.includes(monitor)) {
      windows.osd.destroy()
      windows.dim.destroy()
      monitorWindows.delete(monitor)
    }
  }
  for (const monitor of monitors) {
    if (monitorWindows.has(monitor)) continue
    const osd = new OsdWindow(monitor)
    osd.present()
    const dim = new DimWindow(monitor)
    // a monitor that comes back while idle is dimmed right away
    if (dimmed) dim.dim()
    monitorWindows.set(monitor, { osd, dim })
  }
}

app.start({
  css: style,
  // It's usually best to go with the default Adwaita theme
  // and build off of it, instead of allowing the system theme
  // to potentially mess something up when it is changed.
  // Note: `* { all:unset }` in css is not recommended.
  gtkTheme: "Adwaita",
  // `ags request dim on|off` (hypridle), `ags request keybinds` (SUPER + F1)
  requestHandler(argv, res) {
    const [command, state] = argv
    if (command === "keybinds") {
      toggleKeybinds()
      res("ok")
      return
    }
    if (command !== "dim" || (state !== "on" && state !== "off")) {
      res("usage: dim on|off | keybinds")
      return
    }
    dimmed = state === "on"
    syncMonitorWindows()
    for (const { dim } of monitorWindows.values()) {
      dimmed ? dim.dim() : dim.undim()
    }
    res("ok")
  },
  main() {
    // password prompts (replaces hyprpolkitagent)
    startPolkitAgent()

    // notification daemon and popups (replaces swaync)
    startNotifications()


    // OSD and dim overlay on every monitor, also on ones plugged in later
    syncMonitorWindows()
    app.connect("notify::monitors", () => syncMonitorWindows())

    // Monitor Setup
    const monitorBinding = createBinding(app, "monitors"); // Bind Monitor Array
    return (
      <>
        {monitorBinding.as(monitors => {
          const target = monitors.find(
            m => m.connector === TARGET_MONITOR
          )

          if (!target) return null

          return (
            <Bar
              gdkmonitor={target}
            />
          )
        })}
      </>
    )
  }
})
