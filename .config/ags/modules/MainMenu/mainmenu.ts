//
import { Gdk, Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import { timeout, Timer } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import AstalWp from "gi://AstalWp";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import Island from "../island";
import { ButtonManager, MenuButton } from "../utilities";

const bluetoothController = AstalBluetooth.get_default();
const audioController = AstalWp.get_default()!.get_audio()!;

// promisify Gio functions
Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async");

export default class Menu extends Island {
    private lastRow?: Gtk.Box
    private numberMenuItemsLastRow: number = 0

    constructor() {
        super("");
        this.popover.set_halign(Gtk.Align.END);
        const bluetooth = new BluetoothMenuItem("󰂯", "Bluetooth");
        const power = new PowerItem();
        const audio = new AudioMenuItem("󰕾", "Audio");

        power.connect("power-click", _ => {
            this.popover.set_visible(false);
        });
        // don't keep scanning in the background once the menu is closed
        this.popover?.connect("closed", _ => {
            bluetooth.stopScan();
        });
        // the rename entries of the audio menu need keyboard input
        this.setKeyboardFocus();
        const menuItems = [bluetooth, power, audio];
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


// a row in one of the bluetooth device lists
interface DeviceRow {
    box: Gtk.Box
    actionButton: Gtk.Button
    paired: boolean
}

class BluetoothMenuItem extends MenuItem {
    private bluetoothItems: Gtk.Box
    private listedItems: Map<string, DeviceRow> = new Map();
    private pairedItems: Map<string, DeviceRow> = new Map();
    private deviceHandlers: Map<string, Array<number>> = new Map();
    private pairingTimers: Map<string, Timer> = new Map();
    private pairedBox: Gtk.Box
    private btMenuBox: Gtk.Box
    private pairingRevealer: Gtk.Revealer
    private pairingButton: MenuButton
    private pairingRevealed: boolean = false

    private static readonly INACTIVEPAIRINGLABEL = "Scan";
    private static readonly ACTIVEPAIRINGLABEL = "Stop";
    private static readonly PAIRINGTIMEOUT = 30_000;

    constructor(icon: string, name: string) {
        super(icon, name);
        this.bluetoothItems = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 3,
        });

        this.pairingRevealer = new Gtk.Revealer();
        this.pairingRevealer.set_child(this.bluetoothItems);
        this.pairedBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 3,
        });
        this.btMenuBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL
        });
        this.pairingButton = new MenuButton({
            label: BluetoothMenuItem.INACTIVEPAIRINGLABEL,
        });
        this.buttons.addButton(this.pairingButton);

        this.pairingButton.connect("clicked", _ => {
            if (!this.pairingRevealed) {
                this.startScan();
            } else {
                this.stopScan();
            }
        })
        this.btMenuBox.append(this.pairedBox);
        this.btMenuBox.append(this.pairingButton);
        this.btMenuBox.append(this.pairingRevealer);

        this.revealer.set_child(this.btMenuBox);
        this.buildPairedMenu();
    }

    // lists all known devices and keeps the lists in sync with bluez
    private buildPairedMenu() {
        for (const device of bluetoothController.get_devices()) {
            this.addDevice(device);
        }
        bluetoothController.connect("device-added", (_, device) => this.addDevice(device));
        bluetoothController.connect("device-removed", (_, device) => this.removeDevice(device));
    }

    protected hideMenu(): void {
        super.hideMenu();
        this.stopScan();
    }

    public startScan(): void {
        const mainAdapter = bluetoothController.get_adapter();
        if (mainAdapter === null) {
            this.revealer.set_child(new Gtk.Label({ label: "Not Bluetooth Adapter Found" }));
            return;
        }
        if (!mainAdapter.get_powered()) {
            mainAdapter.set_powered(true);
        }
        this.pairingRevealer.set_reveal_child(true);
        this.pairingRevealed = true;
        this.pairingButton.set_label(BluetoothMenuItem.ACTIVEPAIRINGLABEL);
        try {
            mainAdapter.start_discovery();
        } catch (err) {
            print("starting discovery failed:", err);
        }
    }

    public stopScan(): void {
        if (!this.pairingRevealed) {
            return;
        }
        this.pairingRevealer.set_reveal_child(false);
        this.pairingRevealed = false;
        this.pairingButton.set_label(BluetoothMenuItem.INACTIVEPAIRINGLABEL);
        try {
            bluetoothController.get_adapter()?.stop_discovery();
        } catch (err) {
            print("stopping discovery failed:", err);
        }
    }

    private addDevice(device: AstalBluetooth.Device) {
        if (this.deviceHandlers.has(device.address)) {
            return;
        }
        this.deviceHandlers.set(device.address, [
            device.connect("notify::paired", () => this.onPairedChanged(device)),
            device.connect("notify::connected", () => this.updateDeviceRow(device)),
            device.connect("notify::connecting", () => this.updateDeviceRow(device)),
            device.connect("notify::alias", () => this.placeDevice(device)),
        ]);
        this.placeDevice(device);
    }

    private removeDevice(device: AstalBluetooth.Device) {
        for (const id of this.deviceHandlers.get(device.address) ?? []) {
            device.disconnect(id);
        }
        this.deviceHandlers.delete(device.address);
        this.clearPairingTimer(device.address);
        this.removeRow(device.address);
    }

    // a freshly paired device gets trusted and connected right away
    private onPairedChanged(device: AstalBluetooth.Device) {
        this.clearPairingTimer(device.address);
        if (device.paired) {
            device.set_trusted(true);
            device.connect_device().catch(err => print("connecting", device.alias, "failed:", err));
        }
        this.placeDevice(device);
    }

    // (re)creates the row of the device in the list matching its paired state
    private placeDevice(device: AstalBluetooth.Device) {
        this.removeRow(device.address);
        if (device.paired) {
            const row = this.createDeviceRow(device, true);
            this.pairedBox.append(row.box);
            this.pairedItems.set(device.address, row);
        } else {
            const row = this.createDeviceRow(device, false);
            this.bluetoothItems.append(row.box);
            this.listedItems.set(device.address, row);
        }
        this.updateDeviceRow(device);
    }

    private removeRow(address: string) {
        const listed = this.listedItems.get(address);
        if (listed) {
            this.bluetoothItems.remove(listed.box);
            this.listedItems.delete(address);
        }
        const paired = this.pairedItems.get(address);
        if (paired) {
            this.pairedBox.remove(paired.box);
            this.pairedItems.delete(address);
        }
    }

    private createDeviceRow(device: AstalBluetooth.Device, paired: boolean): DeviceRow {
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
        const actionButton = new Gtk.Button({
            cssClasses: ["small-button"],
            halign: Gtk.Align.END,
        });
        const deleteButton = new Gtk.Button({
            label: "",
            cssClasses: ["small-button"],
            halign: Gtk.Align.END,
        });

        actionButton.connect("clicked", _ => {
            if (paired) {
                this.toggleConnection(device);
            } else {
                this.pairDevice(device);
            }
        });
        // removing unpairs a paired device, or drops a discovered one from bluez
        deleteButton.connect("clicked", _ => {
            try {
                bluetoothController.get_adapter()?.remove_device(device);
            } catch (err) {
                print("removing", device.alias, "failed:", err);
            }
        });

        itemBox.append(actionButton);
        itemBox.append(deleteButton);
        return { box: itemBox, actionButton, paired };
    }

    // syncs the action button with the device state
    private updateDeviceRow(device: AstalBluetooth.Device) {
        const row = this.pairedItems.get(device.address) ?? this.listedItems.get(device.address);
        if (!row) {
            return;
        }
        let busy: boolean;
        if (row.paired) {
            row.actionButton.set_label(device.connected ? "󰂲" : "󰂱");
            busy = device.connecting;
        } else {
            row.actionButton.set_label("󱘖");
            busy = this.pairingTimers.has(device.address);
        }
        if (busy) {
            row.actionButton.add_css_class("small-button-connecting");
        } else {
            row.actionButton.remove_css_class("small-button-connecting");
        }
    }

    private toggleConnection(device: AstalBluetooth.Device) {
        if (device.connecting) {
            return;
        }
        const action = device.connected ? device.disconnect_device() : device.connect_device();
        action.catch(err => print("toggling connection of", device.alias, "failed:", err));
    }

    private pairDevice(device: AstalBluetooth.Device) {
        if (this.pairingTimers.has(device.address)) {
            return;
        }
        try {
            device.pair();
        } catch (err) {
            print("pairing", device.alias, "failed:", err);
            return;
        }
        // stop the connecting animation if pairing never completes
        this.pairingTimers.set(device.address, timeout(BluetoothMenuItem.PAIRINGTIMEOUT, () => {
            this.pairingTimers.delete(device.address);
            this.updateDeviceRow(device);
        }));
        this.updateDeviceRow(device);
    }

    private clearPairingTimer(address: string) {
        this.pairingTimers.get(address)?.cancel();
        this.pairingTimers.delete(address);
    }
}

// a row in one of the audio device lists
interface AudioRow {
    box: Gtk.Box
    nameStack: Gtk.Stack
    nameLabel: Gtk.Label
    nameEntry: Gtk.Entry
    defaultButton: Gtk.Button
    handlers: Array<number>
}

// stores custom audio device names, keyed by the stable pipewire node name
class AudioNameStore {
    private file: Gio.File = Gio.File.new_for_path(
        GLib.build_filenamev([GLib.get_user_config_dir(), "ags", "config", "audio-names.json"]));
    private names: Record<string, string> = {}

    public async read(): Promise<void> {
        try {
            const [contents, _] = await this.file.load_contents_async(null);
            this.names = JSON.parse(new TextDecoder("utf-8").decode(contents));
        } catch {
            this.names = {};
        }
    }

    public get(key: string): string | undefined {
        return this.names[key];
    }

    // an empty name removes the custom name
    public async set(key: string, name: string): Promise<void> {
        if (name === "") {
            delete this.names[key];
        } else {
            this.names[key] = name;
        }
        await this.file.replace_contents_async(
            new TextEncoder().encode(JSON.stringify(this.names, null, 2)),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null);
    }
}

class AudioMenuItem extends MenuItem {
    private outputBox: Gtk.Box
    private inputBox: Gtk.Box
    private rows: Map<number, AudioRow> = new Map();
    private names: AudioNameStore = new AudioNameStore();

    constructor(icon: string, name: string) {
        super(icon, name);
        this.outputBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3 });
        this.inputBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3 });

        const audioMenuBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
        });
        audioMenuBox.append(this.createHeader("󰓃", "Output"));
        audioMenuBox.append(this.outputBox);
        audioMenuBox.append(this.createHeader("", "Input"));
        audioMenuBox.append(this.inputBox);
        this.revealer.set_child(audioMenuBox);

        // load custom names before listing devices, so rows start with the right name
        this.names.read().finally(() => this.buildDeviceLists());
    }

    protected hideMenu(): void {
        super.hideMenu();
        this.cancelRenames();
    }

    private createHeader(icon: string, name: string): Gtk.Label {
        return new Gtk.Label({
            label: `${icon}  ${name}`,
            halign: Gtk.Align.START,
            cssClasses: ["audio-header"],
        });
    }

    // lists all endpoints and keeps the lists in sync with wireplumber
    private buildDeviceLists() {
        for (const speaker of audioController.get_speakers() ?? []) {
            this.addEndpoint(speaker, this.outputBox);
        }
        for (const microphone of audioController.get_microphones() ?? []) {
            this.addEndpoint(microphone, this.inputBox);
        }
        audioController.connect("speaker-added", (_, speaker) => this.addEndpoint(speaker, this.outputBox));
        audioController.connect("speaker-removed", (_, speaker) => this.removeEndpoint(speaker, this.outputBox));
        audioController.connect("microphone-added", (_, microphone) => this.addEndpoint(microphone, this.inputBox));
        audioController.connect("microphone-removed", (_, microphone) => this.removeEndpoint(microphone, this.inputBox));
    }

    private addEndpoint(endpoint: AstalWp.Endpoint, list: Gtk.Box) {
        if (this.rows.has(endpoint.id)) {
            return;
        }
        const row = this.createEndpointRow(endpoint);
        row.handlers = [
            endpoint.connect("notify::is-default", () => this.updateEndpointRow(endpoint)),
            endpoint.connect("notify::description", () => this.updateEndpointRow(endpoint)),
        ];
        list.append(row.box);
        this.rows.set(endpoint.id, row);
        this.updateEndpointRow(endpoint);
    }

    private removeEndpoint(endpoint: AstalWp.Endpoint, list: Gtk.Box) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        for (const id of row.handlers) {
            endpoint.disconnect(id);
        }
        list.remove(row.box);
        this.rows.delete(endpoint.id);
    }

    private displayName(endpoint: AstalWp.Endpoint): string {
        return this.names.get(endpoint.name ?? "") ?? endpoint.description ?? endpoint.name ?? "Unknown";
    }

    private createEndpointRow(endpoint: AstalWp.Endpoint): AudioRow {
        const itemBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
        });
        const defaultButton = new Gtk.Button({
            cssClasses: ["small-button"],
            halign: Gtk.Align.START,
        });
        const nameLabel = new Gtk.Label({
            ellipsize: Pango.EllipsizeMode.END,
            maxWidthChars: 15,
            hexpand: true,
            halign: Gtk.Align.START,
            marginStart: 5,
            marginEnd: 5,
        });
        const nameEntry = new Gtk.Entry({
            hexpand: true,
            widthChars: 15,
            placeholderText: endpoint.description ?? "",
            cssClasses: ["audio-rename-entry"],
        });
        const nameStack = new Gtk.Stack({ hexpand: true });
        nameStack.add_named(nameLabel, "label");
        nameStack.add_named(nameEntry, "entry");

        const renameButton = new Gtk.Button({
            label: "󰏫",
            cssClasses: ["small-button"],
            halign: Gtk.Align.END,
        });

        defaultButton.connect("clicked", _ => endpoint.set_is_default(true));
        renameButton.connect("clicked", _ => {
            if (nameStack.get_visible_child_name() === "entry") {
                this.saveRename(endpoint, nameEntry.get_text());
            } else {
                this.startRename(endpoint);
            }
        });
        // enter saves the new name, an empty name restores the device name
        nameEntry.connect("activate", _ => this.saveRename(endpoint, nameEntry.get_text()));
        const keyController = new Gtk.EventControllerKey();
        keyController.connect("key-pressed", (_controller, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                this.stopRename(endpoint);
                return true;
            }
            return false;
        });
        nameEntry.add_controller(keyController);

        itemBox.append(defaultButton);
        itemBox.append(nameStack);
        itemBox.append(renameButton);
        return { box: itemBox, nameStack, nameLabel, nameEntry, defaultButton, handlers: [] };
    }

    // syncs name and default marker with the endpoint state
    private updateEndpointRow(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        const name = this.displayName(endpoint);
        row.nameLabel.set_label(name);
        row.nameLabel.set_tooltip_text(endpoint.description);
        row.defaultButton.set_label(endpoint.is_default ? "󰄴" : "󰄰");
        if (endpoint.is_default) {
            row.box.add_css_class("audio-default");
        } else {
            row.box.remove_css_class("audio-default");
        }
    }

    private startRename(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        row.nameEntry.set_text(this.names.get(endpoint.name ?? "") ?? "");
        row.nameStack.set_visible_child_name("entry");
        row.nameEntry.grab_focus();
    }

    private saveRename(endpoint: AstalWp.Endpoint, name: string) {
        if (endpoint.name) {
            this.names.set(endpoint.name, name.trim())
                .catch(err => print("saving audio name failed:", err))
                .finally(() => this.updateEndpointRow(endpoint));
        }
        this.stopRename(endpoint);
    }

    private stopRename(endpoint: AstalWp.Endpoint) {
        this.rows.get(endpoint.id)?.nameStack.set_visible_child_name("label");
        this.updateEndpointRow(endpoint);
    }

    private cancelRenames() {
        for (const row of this.rows.values()) {
            row.nameStack.set_visible_child_name("label");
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
GObject.registerClass({ GTypeName: "AudioMenuItem" }, AudioMenuItem);
