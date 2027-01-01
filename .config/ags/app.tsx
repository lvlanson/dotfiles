import { Accessor, For, This } from "ags"
import app from "ags/gtk4/app"
import style from "./bar.scss"
import Bar from "./NewBar"
import OsdWindow from "./modules/OSD/osd"
import DimWindow from "./modules/Dim/dim"
import { startPolkitAgent } from "./modules/Polkit/polkit"
import { toggleKeybinds } from "./modules/Keybinds/keybinds"
import { startNotifications } from "./modules/Notifications/notifications"
import { confirmPower, PowerAction } from "./modules/Power/power"
import { toggleLayouts } from "./modules/Layouts/layouts"
import { toggleLayoutEditor } from "./modules/Layouts/editor"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import { mainMonitor, setMainMonitor, startMainMonitor } from "./modules/mainMonitor"
import { toggleSettings } from "./modules/Settings/settings"
import { toggleQuickSettings } from "./modules/QuickSettings/quicksettings"
import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland"
import { Gtk } from "ags/gtk4"
import { startBarScale } from "./modules/barScale"
import { toggleSystemMonitor } from "./modules/SystemMonitor/systemmonitor"
import { toggleVisualizer } from "./modules/Visualizer/visualizer"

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

// brightness OSD on the focused monitor (the laptop's screen, usually)
async function showBrightnessOsd() {
  try {
    // "device,class,current,percent%,max"
    const percent = parseInt((await execAsync(["brightnessctl", "-m", "-c", "backlight"])).split(",")[3])
    const focused = AstalHyprland.get_default().get_focused_monitor()?.get_name()
    syncMonitorWindows()
    const monitor = app.monitors.find(m => m.get_connector() === focused) ?? app.monitors[0]
    if (monitor && !isNaN(percent)) monitorWindows.get(monitor)?.osd.showBrightness(percent)
  } catch (err) {
    print("brightness osd failed:", err)
  }
}

app.start({
  css: style,
  // It's usually best to go with the default Adwaita theme
  // and build off of it, instead of allowing the system theme
  // to potentially mess something up when it is changed.
  // Note: `* { all:unset }` in css is not recommended.
  gtkTheme: "Adwaita",
  // `ags request dim on|off` (hypridle), `ags request keybinds` (SUPER + F1),
  // `ags request power shutdown|reboot|logout` (SUPER + CTRL + Escape, SUPER + M)
  requestHandler(argv, res) {
    const [command, state] = argv
    if (command === "keybinds") {
      toggleKeybinds()
      res("ok")
      return
    }
    // `ags request visualizer`: the spectrum island on / off (SUPER + SHIFT + A)
    if (command === "visualizer") {
      toggleVisualizer()
      res("ok")
      return
    }
    // `ags request system`: the system monitor's popover
    if (command === "system") {
      toggleSystemMonitor()
      res("ok")
      return
    }
    if (command === "layouts") {
      toggleLayouts()
      res("ok")
      return
    }
    // `ags request osd brightness`: after brightnessctl changed it (keybinds.lua)
    if (command === "osd" && state === "brightness") {
      showBrightnessOsd().then(() => res("ok"))
      return
    }
    // `ags request quicksettings [wifi|output]` (output: SUPER + CTRL + A)
    if (command === "quicksettings") {
      toggleQuickSettings(state)
      res("ok")
      return
    }
    // `ags request settings`: the settings window (gear in quick settings)
    if (command === "settings") {
      toggleSettings()
      res("ok")
      return
    }
    // `ags request main DP-3`: the bar and the notifications move there
    if (command === "main" && state) {
      setMainMonitor(state).then(() => res("ok"))
      return
    }
    if (command === "layout-editor") {
      toggleLayoutEditor()
      res("ok")
      return
    }
    // `ags request power shutdown|reboot|logout`: asks first (keybinds.lua)
    if (command === "power" && ["shutdown", "reboot", "logout"].includes(state)) {
      confirmPower(state as PowerAction)
      res("ok")
      return
    }
    if (command !== "dim" || (state !== "on" && state !== "off")) {
      res("usage: dim on|off | keybinds | layouts | visualizer | system | layout-editor | main <output> | osd brightness | settings | quicksettings [wifi|output] | power shutdown|reboot|logout")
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
    // dark Adwaita no matter what the system prefers: the icons and labels take
    // their color from the theme and are grey on the light one (e.g. when the
    // portal doesn't pass on color-scheme = prefer-dark)
    const gtkSettings = Gtk.Settings.get_default()!
    gtkSettings.gtk_interface_color_scheme = Gtk.InterfaceColorScheme.DARK

    // size of the bar, from the settings window
    startBarScale()

    // password prompts (replaces hyprpolkitagent)
    startPolkitAgent()

    // notification daemon and popups (replaces swaync)
    startNotifications()


    // OSD and dim overlay on every monitor, also on ones plugged in later
    syncMonitorWindows()
    app.connect("notify::monitors", () => syncMonitorWindows())

    // the bar sits on the main monitor (picked in the layout panel); it is made
    // once and its window moves when another one is picked or the main one is
    // unplugged (rebuilding it would leave the old widgets' signals connected)
    startMainMonitor()
    if (!mainMonitor.get()) return null
    return <Bar gdkmonitor={mainMonitor as Accessor<Gdk.Monitor>} />
  }
})
