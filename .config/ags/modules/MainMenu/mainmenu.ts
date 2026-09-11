//
import { Gdk, Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import { timeout } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import GObject from "gnim/gobject";
import { sleep } from "../Hue/controller/hueController";
import Pango from "gi://Pango?version=1.0";
import Island from "../island";
import { ButtonManager, MenuButton } from "../utilities";

const bluetoothController = AstalBluetooth.get_default();

export default class Menu extends Island {
    private lastRow?: Gtk.Box
    private numberMenuItemsLastRow: number = 0

    constructor() {
        super("");
        this.popover.set_halign(Gtk.Align.END);
        const bluetooth = new BluetoothMenuItem("󰂯", "Bluetooth");
        const power = new PowerItem();
        const something = new MenuItem("K", "Test");

        power.connect("power-click", _ => {
            this.popover.set_visible(false);
        });
        const menuItems = [bluetooth, power, something];
        this.setupMenuItems(menuItems);
    }

    private setupMenuItems(menuItems: Array<MenuItem>): void {
        const sizeGroup = new Gtk.SizeGroup({
            mode: Gtk.SizeGroupMode.HORIZONTAL
        });

        for (const item of menuItems) {
            sizeGroup.add_widget(item);
            this.appendMenuItem(item);
        }
    }

    private appendMenuItem(item: MenuItem): void {
        if (this.numberMenuItemsLastRow === 2 || this.numberMenuItemsLastRow === 0) {
            this.lastRow = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 9,
            });
            this.popoverBox.append(this.lastRow);
            this.numberMenuItemsLastRow = 0;
        }
        this.lastRow!.append(item);
        this.numberMenuItemsLastRow++;
    }
}

class MenuItem extends Gtk.Box {
    private labelBox: Gtk.Box
    private menuBox: Gtk.Box
    private statusIndicator: Gtk.Button
    private statusIndicatorLabel: Gtk.Label
    private _isRevealed: boolean = false
    protected revealer: Gtk.Revealer
    protected buttons: ButtonManager = new ButtonManager()

    constructor(icon: string, menu: string) {
        super({
            cssClasses: ["menu-button"],
            hexpand: false,
            vexpand: false,
            valign: Gtk.Align.START
        });

        // setup button management
        const powerItemController = new Gtk.EventControllerMotion();
        powerItemController.connect("enter", (_controller, _x, _y) => {
            this.buttons.styleAll();
        });
        powerItemController.connect("leave", (_controller) => {
            this.buttons.unstyleAll();
        });

        this.add_controller(powerItemController);

        this.labelBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            hexpand: true,
        });
        const iconLabel = new Gtk.Label({ label: icon });
        const seperatorLabel = new Gtk.Label({
            label: "",
            cssClasses: ["item-separator"],
        });
        const menuLabel = new Gtk.Label({
            label: menu,
            halign: Gtk.Align.CENTER,
            hexpand: true,
        });
        this.statusIndicatorLabel = new Gtk.Label({
            label: "",
            cssClasses: ["indicator"],
            halign: Gtk.Align.END
        });
        this.statusIndicator = new Gtk.Button({ cssClasses: ["arrow-button"] });
        this.statusIndicator.set_child(this.statusIndicatorLabel);
        this.labelBox.append(iconLabel);
        this.labelBox.append(seperatorLabel);
        this.labelBox.append(menuLabel);
        this.labelBox.append(this.statusIndicator);

        this.revealer = new Gtk.Revealer();

        this.menuBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            cssClasses: ["menu-box"]
        });
        this.menuBox.append(this.labelBox)
        this.menuBox.append(this.revealer)

        const boxController = new Gtk.GestureClick();
        boxController.connect("released", _ => {
            this.statusIndicatorLabel.add_css_class("indicator-active");
            this._isRevealed = true;
            this.revealer.set_reveal_child(true);
        });
        this.menuBox.add_controller(boxController);

        this.statusIndicator.connect("clicked", _ => {
            if (this._isRevealed) {
                this.hideMenu();
            } else {
                this.revealMenu();
            }
        });
        this.append(this.menuBox);
    }

    protected revealMenu(): void {
        this.statusIndicatorLabel.add_css_class("indicator-active");
        this.revealer.set_reveal_child(true);
        this._isRevealed = true;
    }

    protected hideMenu(): void {
        this.statusIndicatorLabel.remove_css_class("indicator-active");
        this.revealer.set_reveal_child(false);
        this._isRevealed = false;
    }

    get isRevealed(): boolean {
        return this._isRevealed
    }

}

class PowerItem extends MenuItem {
    private revealerBox: Gtk.Box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })

    constructor() {
        super("󰐥", "Power");

        const groupSizer = new Gtk.SizeGroup({
            mode: Gtk.SizeGroupMode.HORIZONTAL
        });
        // create buttons
        this.createButton("󰐥", "Shutdown", groupSizer, "shutdown now");
        this.createButton("󰒲", "Suspend", groupSizer, "systemctl suspend");
        this.createButton("", "Lock Screen", groupSizer, "loginctl lock-session");
        this.createButton("󰜉", "Restart", groupSizer, "reboot");

        this.revealer.set_child(this.revealerBox);
    }

    private createButton(icon: string, name: string, groupSizer: Gtk.SizeGroup, cmd: string | null = null): void {
        const button = new MenuButton();
        const buttonIcon = new Gtk.Label({ label: icon, halign: Gtk.Align.START });
        const buttonLabel = new Gtk.Label({ label: name, hexpand: true, halign: Gtk.Align.CENTER });
        const buttonBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            halign: Gtk.Align.FILL,
            spacing: 20,
            hexpand: true,
        });
        buttonBox.append(buttonIcon);
        buttonBox.append(buttonLabel);
        button.set_child(buttonBox);
        if (cmd !== null) {
            button.connect("clicked", _ => {
                this.emit("power-click");
                button.unstyleOnly();
                execAsync(cmd).catch().finally();
            })
        }
        groupSizer.add_widget(button);
        this.buttons.addButton(button);
        groupSizer.add_widget(button);
        this.revealerBox.append(button);

    }

}


class BluetoothMenuItem extends MenuItem {
    private bluetoothItems: Gtk.Box
    private listedItems: Map<string, Gtk.Box> = new Map();
    private pairedItems: Map<string, AstalBluetooth.Device> | null = null;
    private pairedBox: Gtk.Box
    private btMenuBox: Gtk.Box
    private pairingRevealed: boolean = false

    constructor(icon: string, name: string) {
        super(icon, name);
        this.bluetoothItems = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 3,
        });

        const INACTIVEPAIRINGLABEL = "Scan";
        const ACTIVEPAIRINGLABEL = "Stop";

        const pairingRevealer = new Gtk.Revealer();
        pairingRevealer.set_child(this.bluetoothItems);
        this.pairedBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
        });
        this.btMenuBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL
        });
        const pairingButton = new MenuButton({
            label: INACTIVEPAIRINGLABEL,
        });
        this.buttons.addButton(pairingButton);

        pairingButton.connect("clicked", _ => {
            if (!this.pairingRevealed) {
                pairingRevealer.set_reveal_child(true);
                this.pairingRevealed = true;
                pairingButton.set_label(ACTIVEPAIRINGLABEL);
                const mainAdapter = bluetoothController.get_adapter();
                if (mainAdapter === null) {
                    this.revealer.set_child(new Gtk.Label({ label: "Not Bluetooth Adapter Found" }));
                    return;
                }
                bluetoothController.get_devices();
                this.populateBluetooth(mainAdapter);
            } else {
                pairingRevealer.set_reveal_child(false);
                this.pairingRevealed = false;
                pairingButton.set_label(INACTIVEPAIRINGLABEL);
            }
        })
        this.btMenuBox.append(this.pairedBox);
        this.btMenuBox.append(pairingButton);
        this.btMenuBox.append(pairingRevealer);

        this.revealer.set_child(this.btMenuBox);
    }

    private buildPairedMenu() {
        // Not implemented yet
        this.pairedBox.append(new Gtk.Label({ label: "TBD" }));
    }

    // protected revealMenu(): void {
    //     super.revealMenu();
    //     const mainAdapter = bluetoothController.get_adapter();
    //     if (mainAdapter === null) {
    //         this.revealer.set_child(new Gtk.Label({ label: "Not Bluetooth Adapter Found" }));
    //         return;
    //     }
    //     bluetoothController.get_devices()
    //     this.populateBluetooth(mainAdapter);
    // }

    private async populateBluetooth(mainAdapter: AstalBluetooth.Adapter) {
        mainAdapter.start_discovery();
        while (this.isRevealed) {
            const currentScanned: Array<AstalBluetooth.Device> = [];
            for (const device of bluetoothController.get_devices()) {
                currentScanned.push(device);
                if (Array.from(this.listedItems.keys()).indexOf(device.address) === -1) {
                    const itemBox = this.updateDisocveryItems(device);
                    this.listedItems.set(device.address, itemBox);
                }
            }
            this.syncDiscoveryItems(currentScanned);
            await sleep(1000);
        }
        print("stopping discovery");
        mainAdapter.stop_discovery();
    }

    private updateDisocveryItems(device: AstalBluetooth.Device): Gtk.Box {
        const itemBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
        });
        itemBox.append(new Gtk.Label({
            label: device.alias,
            ellipsize: Pango.EllipsizeMode.END,
            maxWidthChars: 15,
            hexpand: true,
            halign: Gtk.Align.START,
            marginEnd: 5,

        }));
        const pairButton = new Gtk.Button({
            label: "󱘖",
            cssClasses: ["small-button", "small-button-connecting"],
            halign: Gtk.Align.END,
        });
        const deleteButton = new Gtk.Button({
            label: "",
            cssClasses: ["small-button"],
            halign: Gtk.Align.END,
        });
        pairButton.connect("clicked", _ => {
            device.pair();
        });

        itemBox.append(pairButton);
        itemBox.append(deleteButton);
        this.bluetoothItems.append(itemBox);
        return itemBox
    }
    private syncDiscoveryItems(devices: Array<AstalBluetooth.Device>) {
        for (const [listedDevice, itemBox] of this.listedItems.entries()) {
            if (devices.find(device => device.address == listedDevice) === undefined) {
                print("removing", listedDevice, "from", Array.from(this.listedItems.keys()));
                this.bluetoothItems.remove(itemBox);
                this.listedItems.delete(listedDevice);
            }
        }
    }
}


GObject.registerClass({ GTypeName: "MenuClass" }, Menu);
GObject.registerClass({ GTypeName: "MenuItemClass" }, MenuItem);
GObject.registerClass({
    GTypeName: "PowerItemClass",
    Signals: {
        "power-click": {}
    }
}, PowerItem);
GObject.registerClass({ GTypeName: "BluetoothMenuItem" }, BluetoothMenuItem);
