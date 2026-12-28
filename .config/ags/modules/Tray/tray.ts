import AstalTray from "gi://AstalTray?version=0.1";
import AppmenuGLibTranslator from "gi://AppmenuGLibTranslator";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Gtk from "gi://Gtk?version=4.0"
import GObject from "gnim/gobject";

export default class Tray extends Gtk.Box {

    private tray: AstalTray.Tray
    private trayItems: Map<string, Gtk.MenuButton>
    private menuCleanups: Map<string, () => void>

    constructor() {
        super();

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
        menu.set_margin_bottom(100);
        // styled in bar.scss (TRAY MENUS)
        menu.add_css_class("tray-popover");

        trayBtn.popover = menu;
        trayBtn.insert_action_group("dbusmenu", trayItem.actionGroup);
        this.menuCleanups.set(itemId, this.keepMenuFresh(itemId, trayItem, trayBtn, menu));
        this.trayItems.set(itemId, trayBtn);
        this.append(trayBtn);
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
            const apply = () => {
                if (importer !== next || !next.model) return;
                trayBtn.insert_action_group("dbusmenu", next.action_group);
                menu.set_menu_model(next.model);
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
        }
    }
}

GObject.registerClass({
    GTypeName: "TrayClass",
}, Tray);
