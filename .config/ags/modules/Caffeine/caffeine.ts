import Gio from "gi://Gio?version=2.0";
import Island from "../island";
import GLib from "gi://GLib?version=2.0";
import { Gtk } from "ags/gtk4";
import GObject from "gnim/gobject";

export default class Caffeine extends Island {
  private dbusProxy: Gio.DBusProxy | null = null
  private isServiceActive: boolean = false

  constructor() {
    // 󰾪󰅶
    const label = "󰾪";
    super(label, false);
    this.islandLabel.set_margin_end(4);
    this.initMonitor().catch(err => {
      const error = err as Error;
      this.islandLabel.set_label(" ");
      print(error);
    });

    const gesture = new Gtk.GestureClick();
    gesture.connect("pressed", _ => {
      if (this.isServiceActive) {
        this.stopCaffeine();
      } else {
        this.startCaffeine();
      }
    });
    this.add_controller(gesture);
  }

  private async initMonitor() {
    const busType = Gio.BusType.SESSION;

    const managerProxy = Gio.DBusProxy.new_for_bus_sync(
      busType,
      Gio.DBusProxyFlags.NONE,
      null,
      "org.freedesktop.systemd1",
      "/org/freedesktop/systemd1",
      "org.freedesktop.systemd1.Manager",
      null
    );

    const res = managerProxy.call_sync(
      "GetUnit",
      new GLib.Variant("(s)", ["hypridle.service"]),
      Gio.DBusCallFlags.NONE,
      -1,
      null
    );

    const [unitPath] = res.deepUnpack() as [string];

    this.dbusProxy = Gio.DBusProxy.new_for_bus_sync(
      busType,
      Gio.DBusProxyFlags.NONE,
      null,
      "org.freedesktop.systemd1",
      unitPath,
      "org.freedesktop.systemd1.Unit",
      null);

    const variant = this.dbusProxy.get_cached_property("ActiveState");
    if (variant) {
      const state = variant.deepUnpack() as string;
      this.onStateChanged(state);
    }

    this.dbusProxy.connect("g-properties-changed", (_proxy: Gio.DBusProxy, changedProps: GLib.Variant) => {
      const unpacked = changedProps.deepUnpack() as Record<string, GLib.Variant>;
      if ("ActiveState" in unpacked) {
        const state = unpacked["ActiveState"].unpack() as string;
        this.onStateChanged(state);
        print(state, this.isServiceActive);
      }
    });
  }

  private onStateChanged(state: string) {
    this.isServiceActive = state === "active";
    this.islandLabel.set_label(this.isServiceActive ? "󰾪" : "󰅶");
    if (this.isServiceActive) {
      this.islandLabel.remove_css_class("glow-color");
    } else {
      this.islandLabel.add_css_class("glow-color");
    }
  }

  private startCaffeine() {
    if (this.dbusProxy === null) { return }

    this.dbusProxy.call_sync(
      "Start",
      new GLib.Variant("(s)", ["replace"]),
      Gio.DBusCallFlags.NONE,
      -1,
      null
    );
  }

  private stopCaffeine() {
    if (this.dbusProxy === null) { return }

    this.dbusProxy.call_sync(
      "Stop",
      new GLib.Variant("(s)", ["replace"]),
      Gio.DBusCallFlags.NONE,
      -1,
      null
    );
  }
}

GObject.registerClass({ GTypeName: "Caffeine" }, Caffeine);
