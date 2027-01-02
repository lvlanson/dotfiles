import AstalTray from "gi://AstalTray?version=0.1";
import AppmenuGLibTranslator from "gi://AppmenuGLibTranslator";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Gtk from "gi://Gtk?version=4.0"
import GObject from "gnim/gobject";
import { onPassedClick, passClick, takeKeyboard } from "../island";

// the app's name as people write it: Electron apps have none, only an id
// ("discord_status_icon_1"), others leave out the space ("TelegramDesktop")
function appName(item: AstalTray.TrayItem): string {
    const name = (item.get_title() || item.get_id() || "").replace(/_status_icon_\d+$/, "");
    const tooltip = item.get_tooltip_text() ?? "";
    const plain = (text: string) => text.toLowerCase().replace(/\s/g, "");
    if (plain(tooltip) === plain(name)) return tooltip;
    return name.charAt(0).toUpperCase() + name.slice(1);
}

// shows the menu below a heading with the app's name. The heading is the label of
// the first section: a menu inside another one is drawn without its separators
// and with entries twice. Some apps start with their own name, they need none.
function showWithTitle(menu: Gtk.PopoverMenu, item: AstalTray.TrayItem, model: Gio.MenuModel) {
    const name = appName(item);
    const titled = new Gio.Menu();
    for (let i = 0; i < model.get_n_items(); i++) {
        const entry = Gio.MenuItem.new_from_model(model, i);
        if (i === 0) {
            const section = model.get_item_link(0, "section");
            const first = section && section.get_n_items() > 0 ? section.get_item_attribute_value(0, "label", null)?.get_string()[0] : null;
            if (!section) titled.append_section(name, new Gio.Menu());
            else if (first !== name) entry.set_label(name);
        }
        titled.append_item(entry);
    }
    menu.set_menu_model(titled);
}

export default class Tray extends Gtk.Box {

    private tray: AstalTray.Tray
    private trayItems: Map<string, Gtk.MenuButton>
    private menuCleanups: Map<string, () => void>

    constructor() {
        super({ visible: false });

        this.tray = AstalTray.get_default();
        this.tray.connect("item-added", (_, itemId: string) => { this.addItem(itemId) });
        this.tray.connect("item-removed", (_, itemId: string) => { this.removeItem(itemId) });
        this.trayItems = new Map<string, Gtk.MenuButton>();
        this.menuCleanups = new Map<string, () => void>();
    }

    private addItem(itemId: string) {
        const trayBtn = new Gtk.MenuButton({
            alwaysShowArrow: false,
            cssClasses: ["trayBtn", "clearBtn"],
        });
        const trayItem = this.tray.get_item(itemId);
        const img = new Gtk.Image();
        img.set_from_gicon(trayItem.gicon);
        trayBtn.set_child(img);
        trayItem.connect("notify::gicon", () => {
            img.set_from_gicon(trayItem.gicon);
            trayBtn.set_child(img);
        });
        const menu = Gtk.PopoverMenu.new_from_model(trayItem.menuModel);
        menu.set_has_arrow(false);
        menu.set_halign(Gtk.Align.BASELINE_CENTER);
        // styled in bar.scss (TRAY MENUS)
        menu.add_css_class("tray-popover");

        trayBtn.popover = menu;
        trayBtn.insert_action_group("dbusmenu", trayItem.actionGroup);
        this.menuCleanups.set(itemId, this.keepMenuFresh(itemId, trayItem, trayBtn, menu));
        this.trayItems.set(itemId, trayBtn);
        this.append(trayBtn);
        this.set_visible(true);

        const syncTooltip = () => {
            trayBtn.set_tooltip_text(trayItem.get_tooltip_text() || trayItem.get_title() || null);
        };
        for (const prop of ["tooltip-text", "title"]) trayItem.connect(`notify::${prop}`, syncTooltip);
        syncTooltip();
        // left click opens the app, right click its menu. Some only have the menu
        const click = new Gtk.GestureClick({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE });
        // false: GTK opens the menu itself
        const press = (button: number): boolean => {
            if (button === 1 && !trayItem.get_is_menu()) trayItem.activate(0, 0);
            else if (button === 3) trayBtn.popup();
            else {
                if (button === 2) trayItem.secondary_activate(0, 0);
                return false;
            }
            return true;
        };
        click.connect("pressed", (gesture) => {
            if (press(gesture.get_current_button())) gesture.set_state(Gtk.EventSequenceState.CLAIMED);
        });
        // the click that closed another panel
        onPassedClick(trayBtn, button => {
            if (!press(button)) trayBtn.popup();
        });
        takeKeyboard(trayBtn, menu);
        menu.connect("closed", () => passClick(trayBtn));
        trayBtn.add_controller(click);
    }

    // appmenu-glib-translator never re-enables a menu entry once it was disabled
    // (e.g. Mullvad's "Disconnect" after connecting), but a new importer reads the
    // state correctly. So build a new one whenever the app changes its menu.
    private keepMenuFresh(
        itemId: string,
        trayItem: AstalTray.TrayItem,
        trayBtn: Gtk.MenuButton,
        menu: Gtk.PopoverMenu,
    ): () => void {
        // itemId is "<bus name>/<object path>"
        const busName = itemId.split("/")[0];
        const bus = Gio.DBus.session;
        let importer: AppmenuGLibTranslator.Importer | null = null;
        let reloadTimer = 0;

        const load = () => {
            if (!trayItem.menuPath) return;
            const next = new AppmenuGLibTranslator.Importer({
                bus_name: busName,
                object_path: trayItem.menuPath,
            });
            importer = next;
            // the entries arrive bit by bit: shown once they are complete
            let pending = 0;
            const show = () => {
                if (pending) return;
                pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
                    pending = 0;
                    if (importer === next && next.model) showWithTitle(menu, trayItem, next.model);
                    return GLib.SOURCE_REMOVE;
                });
            };
            const apply = () => {
                if (importer !== next || !next.model) return;
                trayBtn.insert_action_group("dbusmenu", next.action_group);
                next.model.connect("items-changed", show);
                show();
            };
            next.connect("notify::model", apply);
            next.connect("notify::action-group", apply);
            apply();
        };

        // apps often send several updates in a row, handle them as one
        const scheduleLoad = () => {
            if (reloadTimer) return;
            reloadTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                reloadTimer = 0;
                load();
                return GLib.SOURCE_REMOVE;
            });
        };

        const subscriptions = ["LayoutUpdated", "ItemsPropertiesUpdated"].map((signal) =>
            bus.signal_subscribe(
                busName, "com.canonical.dbusmenu", signal, null, null,
                Gio.DBusSignalFlags.NONE, scheduleLoad,
            )
        );
        const menuPathHandler = trayItem.connect("notify::menu-path", scheduleLoad);
        load();

        return () => {
            subscriptions.forEach((id) => bus.signal_unsubscribe(id));
            trayItem.disconnect(menuPathHandler);
            if (reloadTimer) GLib.source_remove(reloadTimer);
            importer = null;
        };
    }

    private removeItem(itemId: string) {
        this.menuCleanups.get(itemId)?.();
        this.menuCleanups.delete(itemId);
        if (this.trayItems.has(itemId)) {
            this.remove(this.trayItems.get(itemId)!);
            this.trayItems.delete(itemId);
            this.set_visible(this.trayItems.size > 0);
        }
    }
}

GObject.registerClass({
    GTypeName: "TrayClass",
}, Tray);
