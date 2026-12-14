import Gio from "gi://Gio?version=2.0";
import Island from "../island";
import GLib from "gi://GLib?version=2.0";
import { Gtk } from "ags/gtk4";
import GObject from "gnim/gobject";

// Caffeine: keeps the screens from dimming, locking and turning off while on.
// It asks hypridle for an idle inhibit over org.freedesktop.ScreenSaver (the
// same way video players do) instead of stopping hypridle, so locking before
// suspend keeps working. The inhibit ends with the D-Bus connection, so it
// can't outlive ags.
const BUS_NAME = "org.freedesktop.ScreenSaver";
const OBJECT_PATH = "/org/freedesktop/ScreenSaver";

const ICON_OFF = "󰾪";
const ICON_ON = "󰅶";

export default class Caffeine extends Island {
    private proxy: Gio.DBusProxy | null = null
    private cookie: number | null = null
    private busy: boolean = false

    constructor() {
        super(ICON_OFF, false);
        this.islandLabel.set_margin_end(4);
        this.set_tooltip_text("Caffeine: off");

        // hypridle owns the name; if it restarts, its inhibits are gone
        Gio.bus_watch_name(
            Gio.BusType.SESSION,
            BUS_NAME,
            Gio.BusNameWatcherFlags.NONE,
            () => this.connectProxy(),
            () => {
                this.proxy = null;
                this.setState(null);
            },
        );

        const gesture = new Gtk.GestureClick();
        gesture.connect("pressed", () => this.toggle());
        this.add_controller(gesture);
    }

    private connectProxy() {
        Gio.DBusProxy.new_for_bus(
            Gio.BusType.SESSION,
            Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES | Gio.DBusProxyFlags.DO_NOT_CONNECT_SIGNALS,
            null,
            BUS_NAME,
            OBJECT_PATH,
            BUS_NAME,
            null,
            (_source, result) => {
                try {
                    this.proxy = Gio.DBusProxy.new_for_bus_finish(result);
                } catch (err) {
                    print("caffeine: connecting to hypridle failed:", err);
                }
            },
        );
    }

    private toggle() {
        if (this.busy || this.proxy === null) {
            return;
        }
        this.busy = true;
        const proxy = this.proxy;
        if (this.cookie === null) {
            proxy.call(
                "Inhibit",
                new GLib.Variant("(ss)", ["Caffeine", "Caffeine mode is on"]),
                Gio.DBusCallFlags.NONE,
                -1,
                null,
                (_proxy, result) => {
                    try {
                        const [cookie] = proxy.call_finish(result).deepUnpack() as [number];
                        this.setState(cookie);
                    } catch (err) {
                        print("caffeine: inhibit failed:", err);
                    }
                    this.busy = false;
                },
            );
        } else {
            proxy.call(
                "UnInhibit",
                new GLib.Variant("(u)", [this.cookie]),
                Gio.DBusCallFlags.NONE,
                -1,
                null,
                (_proxy, result) => {
                    try {
                        proxy.call_finish(result);
                    } catch (err) {
                        print("caffeine: uninhibit failed:", err);
                    }
                    this.setState(null);
                    this.busy = false;
                },
            );
        }
    }

    // cookie: the inhibit held, null when caffeine is off
    private setState(cookie: number | null) {
        this.cookie = cookie;
        const on = cookie !== null;
        this.islandLabel.set_label(on ? ICON_ON : ICON_OFF);
        this.set_tooltip_text(on ? "Caffeine: on, the screens stay awake" : "Caffeine: off");
        if (on) {
            this.islandLabel.add_css_class("glow-color");
        } else {
            this.islandLabel.remove_css_class("glow-color");
        }
    }
}

GObject.registerClass({ GTypeName: "Caffeine" }, Caffeine);
