import { timeout, Timer } from "ags/time";
import Astal from "gi://Astal?version=4.0";
import Gdk from "gi://Gdk?version=4.0";
import GObject from "gi://GObject?version=2.0";
import Gtk from "gi://Gtk?version=4.0";
import cairo from "cairo";

// fullscreen click-through overlay that fades the screen dark while idle,
// toggled by hypridle via `ags request dim on|off`
class DimWindowClass extends Astal.Window {
    private _overlay: Gtk.Box;
    private _monitor: Gdk.Monitor;
    private _hideTimeout?: Timer;
    // must match the fade out transition in dim.scss
    private _FADE_OUT_TIME: number = 300;

    constructor(monitor: Gdk.Monitor) {
        super({
            name: "dim",
            namespace: "dim",
            keymode: Astal.Keymode.NONE,
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.IGNORE,
            anchor: Astal.WindowAnchor.TOP | Astal.WindowAnchor.BOTTOM
                | Astal.WindowAnchor.LEFT | Astal.WindowAnchor.RIGHT,
            gdkmonitor: monitor,
            canTarget: false,
        });

        this._monitor = monitor;

        this._overlay = new Gtk.Box({
            cssClasses: ["dim-overlay"],
            hexpand: true,
            vexpand: true,
        });
        this.set_child(this._overlay);

        // let all pointer input pass through to the windows below
        this.connect("map", () => {
            this.get_surface()?.set_input_region(new cairo.Region());
        });
    }

    public dim() {
        this._hideTimeout?.cancel();
        this._hideTimeout = undefined;
        // re-assign the monitor before mapping, otherwise the never-presented
        // window gets mapped on the default monitor instead of its own
        this.gdkmonitor = this._monitor;
        this.set_visible(true);
        // wait for the first frame, so the opacity change gets animated
        timeout(50, () => this._overlay.add_css_class("dimmed"));
    }

    public undim() {
        this._overlay.remove_css_class("dimmed");
        this._hideTimeout?.cancel();
        // unmap once faded out, so the overlay costs nothing while not dimmed
        this._hideTimeout = timeout(this._FADE_OUT_TIME, () => {
            this._hideTimeout = undefined;
            this.set_visible(false);
        });
    }
}

const DimWindow = GObject.registerClass({
    GTypeName: "DimWindow",
}, DimWindowClass);

export default DimWindow;
