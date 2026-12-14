// Size of the bar (settings window: Bar > Size). The base sizes live in
// bar.scss and the module stylesheets; this provider overrides the ones that
// set the height and width of the bar, multiplied by the scale. Popovers keep
// their size: bar.scss gives `.centerbox popover` its own font size.
import { Gdk, Gtk } from "ags/gtk4";
import { getSettings, onSettingsChanged } from "./Settings/store";

const provider = new Gtk.CssProvider();

function px(value: number, scale: number): string {
    return `${Math.round(value * scale * 10) / 10}px`;
}

function css(s: number): string {
    return `
.centerbox { font-size: ${px(15, s)}; }
.centerbox>box>* {
  padding: ${px(5, s)} ${px(18, s)};
  border-radius: ${px(14, s)};
}
.workspace-button { min-width: ${px(22, s)}; padding: ${px(1, s)} ${px(4, s)}; }
.workspace-button label { min-width: ${px(14, s)}; }
.workspace-separator { margin: 0 ${px(4, s)}; }
.trayBtn { margin: 0 ${px(5, s)}; }
.trayBtn image { -gtk-icon-size: ${px(16, s)}; }
`;
}

function apply(scale: number) {
    provider.load_from_string(css(scale));
}

export function startBarScale() {
    // above the app's own stylesheet (USER), so these sizes win
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default()!, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1);
    apply(getSettings().barScale);
    onSettingsChanged((settings, changed) => {
        if (changed.includes("barScale")) apply(settings.barScale);
    });
}
