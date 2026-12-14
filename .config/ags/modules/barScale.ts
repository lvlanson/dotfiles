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
    // a layer-shell window keeps the largest size it ever had and stretches its
    // content to fill it, so a smaller bar would keep its height: drop the
    // remembered size and the window takes the size of its content again
    for (const win of app.get_windows()) {
        if (win instanceof Astal.Window && win.namespace === "bar") win.set_default_size(-1, -1);
    }
}

export function startBarScale() {
    // above the app's own stylesheet (USER), which sets the default of 1
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default()!, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1);
    apply(getSettings().barScale);
    onSettingsChanged((settings, changed) => {
        if (changed.includes("barScale")) apply(settings.barScale);
    });
}
