import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";

// Caffeine: keeps the screens from dimming, locking and turning off while on.
// It asks hypridle for an idle inhibit over org.freedesktop.ScreenSaver (the
// same way video players do) instead of stopping hypridle, so locking before
// suspend keeps working. The inhibit ends with the D-Bus connection, so it
// can't outlive ags. Shown as a tile and an icon in the bar (QuickSettings).
const BUS_NAME = "org.freedesktop.ScreenSaver";
const OBJECT_PATH = "/org/freedesktop/ScreenSaver";

export const CAFFEINE_OFF = "󰾪";
export const CAFFEINE_ON = "󰅶";

class Caffeine {
    private proxy: Gio.DBusProxy | null = null
    private cookie: number | null = null
    private busy = false
    private wanted = false
    private listeners: Array<() => void> = []

    constructor() {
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
    }

    public get on(): boolean {
        return this.cookie !== null;
    }

    public onChange(listener: () => void) {
        this.listeners.push(listener);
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

    public toggle() {
        this.set(!this.on);
    }

    // a change while the last one is still on its way is made up for afterwards
    public set(state: boolean) {
        this.wanted = state;
        if (this.busy || this.proxy === null || state === this.on) {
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
                        this.wanted = false;
                    }
                    this.busy = false;
                    this.set(this.wanted);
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
                    this.set(this.wanted);
                },
            );
        }
    }

    // cookie: the inhibit held, null when caffeine is off
    private setState(cookie: number | null) {
        this.cookie = cookie;
        for (const listener of this.listeners) listener();
    }
}

export const caffeine = new Caffeine();
