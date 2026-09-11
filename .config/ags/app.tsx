import { createBinding, For, This } from "ags"
import app from "ags/gtk4/app"
import style from "./bar.scss"
import Bar from "./NewBar"
import OsdWindow from "./modules/OSD/osd"
import Astal from "gi://Astal?version=4.0"
const TARGET_MONITOR = "HDMI-A-1"

app.start({
  css: style,
  // It's usually best to go with the default Adwaita theme
  // and build off of it, instead of allowing the system theme
  // to potentially mess something up when it is changed.
  // Note: `* { all:unset }` in css is not recommended.
  gtkTheme: "Adwaita",
  main() {


    // OSD Setup
    app.monitors.forEach((monitor) => {
      const osd = new OsdWindow(monitor);
      osd.present()
    })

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
