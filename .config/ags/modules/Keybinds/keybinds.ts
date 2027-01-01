// Keybind overview (SUPER + F1 runs `ags request keybinds`).
// Reads the live binds from `hyprctl binds -j`, so it never goes stale: every
// bind's description is "Category: what it does" (see hypr/modules/keybinds.lua),
// binds with the same description are merged into one row (SUPER + 1 … 9).
// Full-screen overlay on the focused monitor with exclusive keyboard focus;
// type to filter, Escape / SUPER + F1 / a click outside closes it.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";

interface HyprBind {
    modmask: number
    key: string
    description: string
    release: boolean
}

interface Row {
    description: string
    combos: Array<{ mods: string[], key: string }>
}

interface Category {
    name: string
    rows: Row[]
}

const CATEGORY_ORDER = ["Apps", "Screenshots", "Windows", "Workspaces", "Layout", "Media", "System"];
const CATEGORY_ICONS: Record<string, string> = {
    Apps: "󰀻",
    Screenshots: "󰹑",
    Windows: "󰖯",
    Workspaces: "󰕰",
    Layout: "󰕴",
    Media: "󰝚",
    System: "󰒓",
};
const COLUMNS = 3;

// modmask bits in the order they are shown
const MODS: Array<[number, string]> = [[64, "SUPER"], [4, "CTRL"], [8, "ALT"], [1, "SHIFT"]];

const KEY_NAMES: Record<string, string> = {
    "mouse:272": "Left drag",
    "mouse:273": "Right drag",
    "mouse_down": "Scroll ↓",
    "mouse_up": "Scroll ↑",
    "return": "Enter",
    "escape": "Esc",
    "plus": "+",
    "minus": "-",
    "asciicircum": "^",
    "left": "←",
    "right": "→",
    "up": "↑",
    "down": "↓",
    "delete": "Del",
    "xf86audioplay": "Play",
    "xf86audionext": "Next",
    "xf86audioprev": "Prev",
    "xf86audiostop": "Stop",
    "xf86audioraisevolume": "Vol +",
    "xf86audiolowervolume": "Vol −",
    "xf86audiomute": "Mute",
    "xf86audiomicmute": "Mic mute",
};

function keyName(key: string): string {
    return KEY_NAMES[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key);
}

function modNames(modmask: number): string[] {
    return MODS.filter(([bit]) => modmask & bit).map(([, name]) => name);
}

// groups the binds by category and merges the ones with the same description
function buildCategories(binds: HyprBind[]): Category[] {
    const categories = new Map<string, Map<string, Row>>();
    for (const bind of binds) {
        if (!bind.description || bind.release) {
            continue;
        }
        const split = bind.description.indexOf(": ");
        const category = split > 0 ? bind.description.slice(0, split) : "Other";
        const description = split > 0 ? bind.description.slice(split + 2) : bind.description;
        if (!categories.has(category)) {
            categories.set(category, new Map());
        }
        const rows = categories.get(category)!;
        if (!rows.has(description)) {
            rows.set(description, { description, combos: [] });
        }
        rows.get(description)!.combos.push({ mods: modNames(bind.modmask), key: keyName(bind.key) });
    }
    const rank = (name: string) => {
        const index = CATEGORY_ORDER.indexOf(name);
        return index === -1 ? CATEGORY_ORDER.length : index;
    };
    return [...categories.entries()]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([name, rows]) => ({ name, rows: [...rows.values()] }));
}

// the keys of a row as chips: shared modifiers once, then the keys ("1 … 9", "H / J / K / L")
function comboChips(row: Row): Gtk.Box {
    const box = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER });
    const chip = (text: string) => box.append(new Gtk.Label({ label: text, cssClasses: ["kb-key"] }));
    const sep = (text: string) => box.append(new Gtk.Label({ label: text, cssClasses: ["kb-sep"] }));

    const sameMods = row.combos.every(combo => combo.mods.join("+") === row.combos[0].mods.join("+"));
    if (!sameMods) {
        row.combos.forEach((combo, index) => {
            if (index > 0) sep("/");
            for (const mod of combo.mods) chip(mod);
            chip(combo.key);
        });
        return box;
    }
    for (const mod of row.combos[0].mods) chip(mod);
    const keys = row.combos.map(combo => combo.key);
    if (keys.length > 2 && keys.every(key => /^\d$/.test(key))) {
        const sorted = keys.map(Number).sort((a, b) => a - b);
        chip(String(sorted[0]));
        sep("…");
        chip(String(sorted[sorted.length - 1]));
    } else {
        keys.forEach((key, index) => {
            if (index > 0) sep("/");
            chip(key);
        });
    }
    return box;
}

function rowText(row: Row): string {
    return [row.description, ...row.combos.flatMap(combo => [...combo.mods, combo.key])].join(" ").toLowerCase();
}

function focusedMonitor(): Gdk.Monitor | null {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0] ?? null;
}

class KeybindOverview {
    private window: Astal.Window
    private card: Gtk.Box
    private columns: Gtk.Box
    private search: Gtk.SearchEntry
    private empty: Gtk.Label
    private categories: Category[] = []

    constructor(private onClose: () => void) {
        this.search = new Gtk.SearchEntry({ placeholderText: "Filter", widthChars: 24, cssClasses: ["kb-search"] });
        this.search.connect("search-changed", () => this.render());
        this.search.connect("stop-search", () => this.close());

        const header = new Gtk.Box({ spacing: 12 });
        header.append(new Gtk.Label({ label: "󰌌", cssClasses: ["kb-title-icon"] }));
        header.append(new Gtk.Label({ label: "Keybindings", cssClasses: ["kb-title"], hexpand: true, xalign: 0 }));
        header.append(this.search);

        this.columns = new Gtk.Box({ spacing: 28, homogeneous: true });
        this.empty = new Gtk.Label({ label: "No keybinding matches", visible: false, cssClasses: ["kb-empty"] });

        const footer = new Gtk.Label({
            label: "Type to filter  ·  Esc or SUPER + F1 to close",
            cssClasses: ["kb-footer"],
            xalign: 0,
        });

        this.card = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 20,
            cssClasses: ["kb-card"],
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
            hexpand: true,
        });
        this.card.append(header);
        this.card.append(this.columns);
        this.card.append(this.empty);
        this.card.append(footer);

        const backdrop = new Gtk.Box({ cssClasses: ["kb-backdrop"], hexpand: true, vexpand: true });
        backdrop.append(this.card);

        // a click next to the card closes the overview
        const click = new Gtk.GestureClick();
        click.connect("pressed", (_gesture, _n, x, y) => {
            const target = backdrop.pick(x, y, Gtk.PickFlags.DEFAULT);
            if (target === backdrop) {
                this.close();
            }
        });
        backdrop.add_controller(click);

        const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
        this.window = new Astal.Window({
            name: "keybinds",
            namespace: "keybinds",
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.IGNORE,
            keymode: Astal.Keymode.EXCLUSIVE,
            anchor: TOP | BOTTOM | LEFT | RIGHT,
            gdkmonitor: focusedMonitor(),
            application: app,
        });
        this.window.set_child(backdrop);

        // escape closes, any other typing goes to the filter
        const keys = new Gtk.EventControllerKey();
        keys.connect("key-pressed", (_controller, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                this.close();
                return true;
            }
            return false;
        });
        this.window.add_controller(keys);
        this.search.set_key_capture_widget(this.window);

        this.window.present();
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this.search.grab_focus();
            return GLib.SOURCE_REMOVE;
        });
        this.load();
    }

    private async load() {
        try {
            const binds = JSON.parse(await execAsync(["hyprctl", "binds", "-j"])) as HyprBind[];
            this.categories = buildCategories(binds);
        } catch (err) {
            this.empty.set_label(`Could not read the keybindings: ${err}`);
            this.categories = [];
        }
        this.render();
    }

    private render() {
        const filter = this.search.get_text().trim().toLowerCase();
        let child = this.columns.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.columns.remove(child);
            child = next;
        }

        // the categories that still have rows after filtering
        const visible = this.categories
            .map(category => ({
                ...category,
                rows: category.rows.filter(row => filter === "" || rowText(row).includes(filter)
                    || category.name.toLowerCase().includes(filter)),
            }))
            .filter(category => category.rows.length > 0);

        // fill the columns in order, each category goes to the shortest column
        const columns = Array.from({ length: COLUMNS }, () => ({
            box: new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 22, valign: Gtk.Align.START }),
            height: 0,
        }));
        for (const category of visible) {
            const column = columns.reduce((a, b) => (b.height < a.height ? b : a));
            column.box.append(this.categorySection(category));
            column.height += category.rows.length + 2;
        }
        for (const column of columns) {
            this.columns.append(column.box);
        }
        this.empty.set_visible(visible.length === 0);
    }

    private categorySection(category: Category): Gtk.Box {
        const section = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
        const title = new Gtk.Box({ spacing: 8, cssClasses: ["kb-category"] });
        title.append(new Gtk.Label({ label: CATEGORY_ICONS[category.name] ?? "󰌌", cssClasses: ["kb-category-icon"] }));
        title.append(new Gtk.Label({ label: category.name.toUpperCase(), xalign: 0 }));
        section.append(title);

        for (const row of category.rows) {
            const box = new Gtk.Box({ spacing: 12, cssClasses: ["kb-row"] });
            box.append(new Gtk.Label({
                label: row.description,
                xalign: 0,
                hexpand: true,
                wrap: true,
                wrapMode: Pango.WrapMode.WORD_CHAR,
                maxWidthChars: 26,
            }));
            box.append(comboChips(row));
            section.append(box);
        }
        return section;
    }

    public close() {
        this.window.close();
        this.window.destroy();
        this.onClose();
    }
}

let overview: KeybindOverview | null = null;

// opens the overview, or closes it when it is open
export function toggleKeybinds() {
    if (overview) {
        overview.close();
    } else {
        overview = new KeybindOverview(() => { overview = null; });
    }
}
