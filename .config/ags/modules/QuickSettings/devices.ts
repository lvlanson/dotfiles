// device lists shown on the sub-pages of the quick settings panel
import { Gdk, Gtk } from "ags/gtk4";
import { timeout, Timer } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import AstalWp from "gi://AstalWp";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";

const bluetooth = AstalBluetooth.get_default();
const audio = AstalWp.get_default()!.get_audio()!;

Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async");

function sectionLabel(text: string): Gtk.Label {
    return new Gtk.Label({ label: text, halign: Gtk.Align.START, cssClasses: ["qs-section"] });
}

function iconButton(label: string, tooltip: string): Gtk.Button {
    return new Gtk.Button({ label, tooltipText: tooltip, cssClasses: ["qs-small-button"], valign: Gtk.Align.CENTER });
}

// ---------------------------------------------------------------- bluetooth

// a row in one of the bluetooth device lists
interface DeviceRow {
    box: Gtk.Box
    actionButton: Gtk.Button
    paired: boolean
}

export class BluetoothDevices extends Gtk.Box {
    private pairedBox: Gtk.Box
    private foundBox: Gtk.Box
    private foundSection: Gtk.Box
    private scanButton: Gtk.Button
    private pairedItems: Map<string, DeviceRow> = new Map();
    private foundItems: Map<string, DeviceRow> = new Map();
    private deviceHandlers: Map<string, Array<number>> = new Map();
    private pairingTimers: Map<string, Timer> = new Map();
    private scanning: boolean = false

    private static readonly PAIRINGTIMEOUT = 30_000;

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });

        this.pairedBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.foundBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.foundSection = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, visible: false });
        this.foundSection.append(sectionLabel("FOUND"));
        this.foundSection.append(this.foundBox);

        this.scanButton = new Gtk.Button({ label: "Scan for devices", cssClasses: ["qs-pill"], halign: Gtk.Align.START });
        this.scanButton.connect("clicked", () => this.scanning ? this.stopScan() : this.startScan());

        this.append(sectionLabel("PAIRED"));
        this.append(this.pairedBox);
        this.append(this.scanButton);
        this.append(this.foundSection);

        for (const device of bluetooth.get_devices()) {
            this.addDevice(device);
        }
        bluetooth.connect("device-added", (_, device) => this.addDevice(device));
        bluetooth.connect("device-removed", (_, device) => this.removeDevice(device));
    }

    public startScan(): void {
        const adapter = bluetooth.get_adapter();
        if (adapter === null) {
            this.scanButton.set_label("No bluetooth adapter found");
            return;
        }
        if (!adapter.get_powered()) {
            adapter.set_powered(true);
        }
        this.scanning = true;
        this.foundSection.set_visible(true);
        this.scanButton.set_label("Stop scanning");
        this.scanButton.add_css_class("qs-busy");
        try {
            adapter.start_discovery();
        } catch (err) {
            print("starting discovery failed:", err);
        }
    }

    public stopScan(): void {
        if (!this.scanning) {
            return;
        }
        this.scanning = false;
        this.foundSection.set_visible(false);
        this.scanButton.set_label("Scan for devices");
        this.scanButton.remove_css_class("qs-busy");
        try {
            bluetooth.get_adapter()?.stop_discovery();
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
        const row = this.createDeviceRow(device, device.paired);
        if (device.paired) {
            this.pairedBox.append(row.box);
            this.pairedItems.set(device.address, row);
        } else {
            this.foundBox.append(row.box);
            this.foundItems.set(device.address, row);
        }
        this.updateDeviceRow(device);
    }

    private removeRow(address: string) {
        const found = this.foundItems.get(address);
        if (found) {
            this.foundBox.remove(found.box);
            this.foundItems.delete(address);
        }
        const paired = this.pairedItems.get(address);
        if (paired) {
            this.pairedBox.remove(paired.box);
            this.pairedItems.delete(address);
        }
    }

    private createDeviceRow(device: AstalBluetooth.Device, paired: boolean): DeviceRow {
        const box = new Gtk.Box({ spacing: 6, cssClasses: ["qs-row"] });
        box.append(new Gtk.Label({
            label: device.alias,
            tooltipText: device.alias,
            ellipsize: Pango.EllipsizeMode.END,
            hexpand: true,
            xalign: 0,
        }));
        const actionButton = new Gtk.Button({ cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER });
        const removeButton = iconButton("󰆴", paired ? "Forget device" : "Remove from list");

        actionButton.connect("clicked", () => paired ? this.toggleConnection(device) : this.pairDevice(device));
        // removing unpairs a paired device, or drops a discovered one from bluez
        removeButton.connect("clicked", () => {
            try {
                bluetooth.get_adapter()?.remove_device(device);
            } catch (err) {
                print("removing", device.alias, "failed:", err);
            }
        });

        box.append(actionButton);
        box.append(removeButton);
        return { box, actionButton, paired };
    }

    // syncs the row with the device state
    private updateDeviceRow(device: AstalBluetooth.Device) {
        const row = this.pairedItems.get(device.address) ?? this.foundItems.get(device.address);
        if (!row) {
            return;
        }
        let busy: boolean;
        if (row.paired) {
            row.actionButton.set_label(device.connected ? "Disconnect" : "Connect");
            busy = device.connecting;
        } else {
            row.actionButton.set_label("Pair");
            busy = this.pairingTimers.has(device.address);
        }
        if (device.connected) {
            row.box.add_css_class("qs-row-active");
        } else {
            row.box.remove_css_class("qs-row-active");
        }
        if (busy) {
            row.actionButton.add_css_class("qs-busy");
        } else {
            row.actionButton.remove_css_class("qs-busy");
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
        // stop the busy animation if pairing never completes
        this.pairingTimers.set(device.address, timeout(BluetoothDevices.PAIRINGTIMEOUT, () => {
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

// -------------------------------------------------------------------- audio

// stores custom audio device names, keyed by the stable pipewire node name
class AudioNameStore {
    private file: Gio.File = Gio.File.new_for_path(
        GLib.build_filenamev([GLib.get_user_config_dir(), "ags", "config", "audio-names.json"]));
    private names: Record<string, string> = {}
    private loaded: Promise<void>

    constructor() {
        this.loaded = this.read();
    }

    public get ready(): Promise<void> {
        return this.loaded;
    }

    private async read(): Promise<void> {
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
        this.emitter.emit("changed");
    }

    // lets the panel's device labels follow renames
    public emitter = new NameStoreEmitter();
}

class NameStoreEmitter extends GObject.Object { }
GObject.registerClass({ GTypeName: "QsNameStoreEmitter", Signals: { "changed": {} } }, NameStoreEmitter);

export const audioNames = new AudioNameStore();

// the name shown for an endpoint: the custom one, else its description
export function endpointName(endpoint: AstalWp.Endpoint | null): string {
    if (!endpoint) {
        return "No device";
    }
    return audioNames.get(endpoint.name ?? "") ?? endpoint.description ?? endpoint.name ?? "Unknown";
}

// a row in an audio device list
interface AudioRow {
    box: Gtk.Box
    nameStack: Gtk.Stack
    nameLabel: Gtk.Label
    nameEntry: Gtk.Entry
    handlers: Array<number>
}

// all outputs or inputs: click one to make it the default, the pencil renames it
export class AudioDevices extends Gtk.Box {
    private list: Gtk.Box
    private rows: Map<number, AudioRow> = new Map();

    constructor(kind: "speaker" | "microphone") {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.append(this.list);

        // load custom names before listing devices, so rows start with the right name
        audioNames.ready.finally(() => {
            const endpoints = kind === "speaker" ? audio.get_speakers() : audio.get_microphones();
            for (const endpoint of endpoints ?? []) {
                this.addEndpoint(endpoint);
            }
            audio.connect(`${kind}-added`, (_: unknown, endpoint: AstalWp.Endpoint) => this.addEndpoint(endpoint));
            audio.connect(`${kind}-removed`, (_: unknown, endpoint: AstalWp.Endpoint) => this.removeEndpoint(endpoint));
        });
    }

    // leaves any rename that is still open
    public cancelRenames() {
        for (const row of this.rows.values()) {
            row.nameStack.set_visible_child_name("label");
        }
    }

    private addEndpoint(endpoint: AstalWp.Endpoint) {
        if (this.rows.has(endpoint.id)) {
            return;
        }
        const row = this.createRow(endpoint);
        row.handlers = [
            endpoint.connect("notify::is-default", () => this.updateRow(endpoint)),
            endpoint.connect("notify::description", () => this.updateRow(endpoint)),
        ];
        this.list.append(row.box);
        this.rows.set(endpoint.id, row);
        this.updateRow(endpoint);
    }

    private removeEndpoint(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        for (const id of row.handlers) {
            endpoint.disconnect(id);
        }
        this.list.remove(row.box);
        this.rows.delete(endpoint.id);
    }

    private createRow(endpoint: AstalWp.Endpoint): AudioRow {
        const box = new Gtk.Box({ spacing: 8, cssClasses: ["qs-row"] });
        const dot = new Gtk.Box({ cssClasses: ["qs-dot"], valign: Gtk.Align.CENTER });

        // the name is a button: clicking it makes the device the default
        const nameLabel = new Gtk.Label({ ellipsize: Pango.EllipsizeMode.END, xalign: 0 });
        const selectButton = new Gtk.Button({ cssClasses: ["qs-row-button"], hexpand: true });
        const selectBox = new Gtk.Box({ spacing: 10 });
        selectBox.append(dot);
        selectBox.append(nameLabel);
        selectButton.set_child(selectBox);
        selectButton.connect("clicked", () => endpoint.set_is_default(true));

        const nameEntry = new Gtk.Entry({
            hexpand: true,
            placeholderText: endpoint.description ?? "",
            cssClasses: ["qs-rename-entry"],
        });
        const nameStack = new Gtk.Stack({ hexpand: true });
        nameStack.add_named(selectButton, "label");
        nameStack.add_named(nameEntry, "entry");

        const renameButton = iconButton("󰏫", "Rename");
        renameButton.connect("clicked", () => {
            if (nameStack.get_visible_child_name() === "entry") {
                this.saveRename(endpoint, nameEntry.get_text());
            } else {
                this.startRename(endpoint);
            }
        });
        // enter saves the new name, an empty name restores the device name, escape cancels
        nameEntry.connect("activate", () => this.saveRename(endpoint, nameEntry.get_text()));
        const keyController = new Gtk.EventControllerKey();
        keyController.connect("key-pressed", (_controller, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                this.stopRename(endpoint);
                return true;
            }
            return false;
        });
        nameEntry.add_controller(keyController);

        box.append(nameStack);
        box.append(renameButton);
        return { box, nameStack, nameLabel, nameEntry, handlers: [] };
    }

    // syncs name and default marker with the endpoint state
    private updateRow(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        row.nameLabel.set_label(endpointName(endpoint));
        row.nameLabel.set_tooltip_text(endpoint.description);
        if (endpoint.is_default) {
            row.box.add_css_class("qs-row-active");
        } else {
            row.box.remove_css_class("qs-row-active");
        }
    }

    private startRename(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        row.nameEntry.set_text(audioNames.get(endpoint.name ?? "") ?? "");
        row.nameStack.set_visible_child_name("entry");
        row.nameEntry.grab_focus();
    }

    private saveRename(endpoint: AstalWp.Endpoint, name: string) {
        if (endpoint.name) {
            audioNames.set(endpoint.name, name.trim())
                .catch(err => print("saving audio name failed:", err))
                .finally(() => this.updateRow(endpoint));
        }
        this.stopRename(endpoint);
    }

    private stopRename(endpoint: AstalWp.Endpoint) {
        this.rows.get(endpoint.id)?.nameStack.set_visible_child_name("label");
        this.updateRow(endpoint);
    }
}

GObject.registerClass({ GTypeName: "QsBluetoothDevices" }, BluetoothDevices);
GObject.registerClass({ GTypeName: "QsAudioDevices" }, AudioDevices);
