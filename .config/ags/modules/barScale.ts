// Size of the bar (settings window: Bar > Size). Every size in the bar's
// stylesheets is written as variables.bar(<px>) = <px> * var(--bar-scale),
// so setting --bar-scale here scales the text, icons, padding, gaps and glow
// together. Popovers keep their size: bar.scss gives them a fixed font size.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import Astal from "gi://Astal?version=4.0";
import { getSettings, onSettingsChanged } from "./Settings/store";

const provider = new Gtk.CssProvider();

function apply(scale: number) {
    provider.load_from_string(`.centerbox { --bar-scale: ${scale}; }`);
    for (const win of app.get_windows()) {
        if (win instanceof Astal.Window && win.namespace === "bar") resetSize(win);
    }
}

// a layer-shell window keeps the largest size it ever had and stretches its
// content to fill it, so a smaller bar would keep its height: drop the
// remembered height so it takes the height of its content again. The width
// stays the monitor's: with -1 the window shrinks to its content's width too
// and the islands bunch up in the middle instead of staying in the corners.
function resetSize(win: Astal.Window) {
    win.set_default_size(win.get_gdkmonitor()?.get_geometry().width ?? -1, -1);
}

export function startBarScale() {
    // above the app's own stylesheet (USER), which sets the default of 1
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default()!, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1);
    apply(getSettings().barScale);
    // the bar moves when another main monitor is picked: take that one's width
    app.connect("window-added", (_app, win) => {
        if (win instanceof Astal.Window && win.namespace === "bar") {
            win.connect("notify::gdkmonitor", () => resetSize(win));
        }
    });
    onSettingsChanged((settings, changed) => {
        if (changed.includes("barScale")) apply(settings.barScale);
    });
}
