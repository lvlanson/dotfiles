import AstalTray from "gi://AstalTray?version=0.1";
import Gtk from "gi://Gtk?version=4.0"
import GObject from "gnim/gobject";

export default class Tray extends Gtk.Box {

    private tray: AstalTray.Tray
    private trayItems: Map<string, Gtk.MenuButton>

    constructor() {
        super();

        this.tray = AstalTray.get_default();
        this.tray.connect("item-added", (_, itemId: string) => { this.addItem(itemId) });
        this.tray.connect("item-removed", (_, itemId: string) => { this.removeItem(itemId) });
        this.trayItems = new Map<string, Gtk.MenuButton>();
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
        menu.get_child()?.add_css_class("tray-popover");
        menu.get_child()?.add_css_class("popover-style");
        menu.add_css_class("tray-popover");


        trayBtn.popover = menu;
        trayBtn.insert_action_group("dbusmenu", trayItem.actionGroup);
        trayItem.connect("notify::action-group", () => {
            trayBtn.insert_action_group("dbusmenu", trayItem.actionGroup);
        });
        this.trayItems.set(itemId, trayBtn);
        this.append(trayBtn);
    }

    private removeItem(itemId: string) {
        if (this.trayItems.has(itemId)) {
            this.remove(this.trayItems.get(itemId)!);
            this.trayItems.delete(itemId);
        }
    }
}

GObject.registerClass({
    GTypeName: "TrayClass",
}, Tray);
