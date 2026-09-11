import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import { onCleanup, onMount } from "ags"
import Tray from "./modules/Tray/tray";
import Hue from "./modules/Hue/hue";
import Menu from "./modules/MainMenu/mainmenu";

// components
import AppIndicator from "./modules/AppIndicator/AppIndicator"
import Clock from "./modules/Clock/Clock"
import { Gtk } from "ags/gtk4";
import SystemMonitor from "./modules/SystemMonitor/systemmonitor";
import MusicDownloader from "./modules/MusicDownloader/musicdownloader";
import Caffeine from "./modules/Caffeine/caffeine";

export default function Bar({ gdkmonitor }: { gdkmonitor: Gdk.Monitor }) {
  let win: Astal.Window
  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
  onCleanup(() => {
    win.destroy()
  })

  return (
    <window
      $={self => {
        win = self
      }}
      visible namespace="bar"
      gdkmonitor={gdkmonitor}
      exclusivity={Astal.Exclusivity.EXCLUSIVE}
      anchor={TOP | LEFT | RIGHT}>
      <centerbox class="centerbox">
        <box $type="start" class="start">
          <Clock />
        </box>
        <box $type="center">
          <AppIndicator />
        </box>
        <box $type="end" class="end">
          <MusicDownloader />
          <SystemMonitor />
          <Hue />
          <Caffeine />
          <Tray />
          <Menu gdkmonitor={gdkmonitor} />
        </box>
      </centerbox>
    </window>
  )
}
