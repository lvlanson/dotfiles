// An island of the bar: a label and, if wanted, a panel (popover) below it.
// Escape closes the panel. While one is open GTK swallows the click that closes
// it, so a click on another island is passed on from here: one click switches.
import { Gdk, Gtk } from "ags/gtk4";
import GLib from "gi://GLib?version=2.0";
import Gtk4LayerShell from "gi://Gtk4LayerShell?version=1.0";
import GObject from "gnim/gobject";
import IconLabel from "./iconLabel";
import { toggleClass } from "./ui";

// what a click that closed a panel does on the widget it hit
const clickTargets = new WeakMap<Gtk.Widget, (button: number) => void>();

export function onPassedClick(widget: Gtk.Widget, run: (button: number) => void) {
  clickTargets.set(widget, run);
}

// how long to look for the pressed pointer: the panel may be gone before the
// press is reported, and the pointer is only found once the panel is gone
const PASS_TRIES = 8;
const PASS_WAIT = 15;

// call when a popover of the bar closes: runs the widget under a pressed pointer
export function passClick(from: Gtk.Widget) {
  const root = from.get_root() as Gtk.Window | null;
  const surface = root?.get_surface();
  const pointer = root?.get_display().get_default_seat()?.get_pointer();
  if (!root || !surface || !pointer) return;
  // 0: no button down, closed by Escape or from the program
  const pressed = () => {
    const mask = surface.get_device_position(pointer)[3];
    return mask & Gdk.ModifierType.BUTTON1_MASK ? 1 : mask & Gdk.ModifierType.BUTTON3_MASK ? 3 : 0;
  };
  let button = pressed();
  let tries = 0;
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, PASS_WAIT, () => {
    button ||= pressed();
    const [inside, x, y] = surface.get_device_position(pointer);
    if (!inside || button === 0) return ++tries < PASS_TRIES ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
    const [dx, dy] = root.get_surface_transform();
    for (let widget = root.pick(x - dx, y - dy, Gtk.PickFlags.DEFAULT); widget && widget !== from; widget = widget.get_parent()) {
      const run = clickTargets.get(widget);
      if (!run) continue;
      run(button);
      break;
    }
    return GLib.SOURCE_REMOVE;
  });
}

// text fields and Escape need the keyboard while a popover of the bar is open. It
// also makes Hyprland report the click that closes it (see passClick)
export function takeKeyboard(widget: Gtk.Widget, popover: Gtk.Popover) {
  const keyboard = (mode: Gtk4LayerShell.KeyboardMode) => {
    const win = widget.get_root() as Gtk.Window | null;
    if (win && Gtk4LayerShell.is_layer_window(win)) Gtk4LayerShell.set_keyboard_mode(win, mode);
  };
  popover.connect("show", () => {
    // a pinned panel leaves the keyboard to the windows
    if (popover.get_autohide()) keyboard(Gtk4LayerShell.KeyboardMode.ON_DEMAND);
  });
  popover.connect("closed", () => keyboard(Gtk4LayerShell.KeyboardMode.NONE));
}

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
        spacing: 12,
      });
      this.popover.set_child(this.popoverBox);
      this.popover.set_parent(this);
      // lit up while its panel is open; in a group of islands the group is
      const lit = (open: boolean) => {
        const parent = this.get_parent();
        toggleClass(parent?.has_css_class("island-group") ? parent : this, "island-open", open);
      };
      this.popover.connect("show", () => lit(true));
      this.popover.connect("closed", () => {
        lit(false);
        passClick(this);
      });
      const gesture = new Gtk.GestureClick();
      gesture.connect("pressed", () => this.popover!.popup());
      this.add_controller(gesture);
      onPassedClick(this, button => {
        if (button === 1) this.popover!.popup();
      });
      this.setKeyboardFocus();
    }
  }

  private setKeyboardFocus() {
    const popover = this.popover!;
    takeKeyboard(this, popover);
    popover.connect("show", () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (popover.get_autohide()) this.grab_focus();
      return GLib.SOURCE_REMOVE;
    }));
    // fields that use Escape themselves (renaming) come first
    const keys = new Gtk.EventControllerKey();
    keys.connect("key-pressed", (_controller, keyval) => {
      if (keyval !== Gdk.KEY_Escape) return false;
      popover.popdown();
      return true;
    });
    popover.add_controller(keys);
  }
}

GObject.registerClass({ GTypeName: "Island" }, Island);
