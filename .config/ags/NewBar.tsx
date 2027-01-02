import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import { Accessor, onCleanup, onMount } from "ags"
import Tray from "./modules/Tray/tray";
import QuickSettings from "./modules/QuickSettings/quicksettings";

// components
import Workspaces from "./modules/Workspaces/workspaces"
import Clock from "./modules/Clock/clock"
import NowPlaying from "./modules/Media/nowPlaying"
import { Gtk } from "ags/gtk4";
import SystemMonitor from "./modules/SystemMonitor/systemmonitor";
import MusicDownloader from "./modules/MusicDownloader/musicdownloader";
import Notifications from "./modules/Notifications/notifications";
import Layouts from "./modules/Layouts/layouts";
import RecordingTime from "./modules/Recording/recording";
import Battery from "./modules/Battery/battery";
import Visualizer from "./modules/Visualizer/visualizer";

export default function Bar({ gdkmonitor }: { gdkmonitor: Gdk.Monitor | Accessor<Gdk.Monitor> }) {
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
      application={app}
      gdkmonitor={gdkmonitor}
      exclusivity={Astal.Exclusivity.EXCLUSIVE}
      anchor={TOP | LEFT | RIGHT}>
      <centerbox class="centerbox">
        <box $type="start" class="start">
          <Clock />
          <NowPlaying />
        </box>
        <box $type="center">
          <Workspaces />
        </box>
        <box $type="end" class="end">
          {/* status | tools | apps | messages and settings */}
          <Visualizer />
          <SystemMonitor />
          <box class="island-group">
            <MusicDownloader />
            <Layouts />
            <RecordingTime />
          </box>
          <Tray />
          <Notifications />
          <Battery />
          <QuickSettings />
        </box>
      </centerbox>
    </window>
  )
}
