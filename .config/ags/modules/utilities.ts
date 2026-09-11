import { Gtk } from "ags/gtk4";
import GObject from "gnim/gobject";

export class ButtonManager {
  private buttonArray: Array<MenuButton> = []

  constructor(buttonArray?: Array<MenuButton>) {
    if (buttonArray !== undefined) {
      this.buttonArray = buttonArray
    }
  }

  public addButton(button: MenuButton) {
    this.buttonArray.push(button);
  }

  public styleAll(): void {
    for (let button of this.buttonArray) {
      button.add_css_class("item-button-hover");
      button.remove_css_class("item-button-not-hover");
    }
  }

  public unstyleAll(): void {
    for (let button of this.buttonArray) {
      button.add_css_class("item-button-not-hover");
      button.remove_css_class("item-button-hover");
    }
  }

}

export class MenuButton extends Gtk.Button {
  constructor(props?: Partial<Gtk.Button.ConstructorProps>) {
    if (!props) {
      props = {}
    }
    if (!props.hexpand) {
      props["hexpand"] = true;
    }
    if (props.halign) {
      props["halign"] = Gtk.Align.FILL;
    }
    super(props);

    this.add_css_class("item-button-not-hover");
    this.add_css_class("item-button");

    const controller = new Gtk.EventControllerMotion();
    controller.connect("enter", (_controller, _x, _y) => {
      this.styleOnly();
    });
    controller.connect("leave", (_controller) => {
      this.unstyleOnly();
    });
    this.add_controller(controller);
  }

  public styleOnly(): void {
    this.add_css_class("item-button-not-hover");
    this.remove_css_class("item-button-hover");
  }

  public unstyleOnly(): void {
    this.add_css_class("item-button-hover");
    this.remove_css_class("item-button-not-hover");

  }
}

GObject.registerClass({ GTypeName: "MenuButton" }, MenuButton);
