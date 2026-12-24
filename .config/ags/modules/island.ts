import { Gtk } from "ags/gtk4";
import GLib from "gi://GLib?version=2.0";
import Gtk4LayerShell from "gi://Gtk4LayerShell?version=1.0";
import GObject from "gnim/gobject";
import IconLabel from "./iconLabel";

export default class Island extends Gtk.Box {
  protected popover: Gtk.Popover | null = null
  protected popoverBox: Gtk.Box | null = null
  protected islandLabel: IconLabel

  constructor(label: string, hasPopover: boolean = true, props?: Partial<Gtk.Box.ConstructorProps>) {
    super(props);
    this.add_css_class("hoverable");

    // centred by what it draws, see iconLabel.ts
    this.islandLabel = new IconLabel(label);
    this.append(this.islandLabel);

    if (hasPopover) {
      this.popover = new Gtk.Popover({
        hasArrow: false,
        cssClasses: ["island-popover"],
        halign: Gtk.Align.BASELINE_FILL,
        hexpand: false,
      });
      this.popoverBox = new Gtk.Box({
        cssClasses: ["menu-popover"],
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 9,
      });
      this.popover.set_child(this.popoverBox);
      this.popover.set_parent(this);
      const gesture = new Gtk.GestureClick();
      gesture.connect("pressed", () => {
        if (this.popover) {
          this.popover.popup();
        }
      });

      this.add_controller(gesture);
    }
  }

  protected setKeyboardFocus() {
    if (this.popover !== null) {
      this.popover.connect("show", () => {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
          this.grab_focus();
          return GLib.SOURCE_REMOVE;
        });
      });

      this.popover.connect("show", () => {
        const win = this.get_root() as Gtk.Window;
        Gtk4LayerShell.set_keyboard_mode(win, Gtk4LayerShell.KeyboardMode.ON_DEMAND);
      });

      this.popover.connect("closed", () => {
        const win = this.get_root() as Gtk.Window;
        Gtk4LayerShell.set_keyboard_mode(win, Gtk4LayerShell.KeyboardMode.NONE);
      });
    }
  }
}

GObject.registerClass({ GTypeName: "Island" }, Island);
