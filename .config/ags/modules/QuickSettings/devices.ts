// device lists shown on the sub-pages of the quick settings panel
import { Gdk, Gtk } from "ags/gtk4";
import { timeout, Timer } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import AstalWp from "gi://AstalWp";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";
import IconLabel from "../iconLabel";
import { sectionLabel } from "../ui";
import Pango from "gi://Pango?version=1.0";

const bluetooth = AstalBluetooth.get_default();
const audio = AstalWp.get_default()!.get_audio()!;

Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async");
// the gir has no finish-func annotation, so gjs does not turn these into
// promises by itself: called without a callback they throw a TypeError
Gio._promisify(AstalBluetooth.Device.prototype, "connect_device", "connect_device_finish");
Gio._promisify(AstalBluetooth.Device.prototype, "disconnect_device", "disconnect_device_finish");

function iconButton(label: string, tooltip: string): Gtk.Button {
    return new Gtk.Button({ label, tooltipText: tooltip, cssClasses: ["qs-small-button"], valign: Gtk.Align.CENTER });
}

// ---------------------------------------------------------------- bluetooth

// a row in one of the bluetooth device lists
interface DeviceRow {
    box: Gtk.Box
    button: Gtk.Button
    // the line under the name: connected, or why the last attempt failed
    status: Gtk.Label
    paired: boolean
}

// "80%" for a connected device that tells its battery level, else ""
export function batteryText(device: AstalBluetooth.Device): string {
    const level = device.battery_percentage;
    return device.connected && level >= 0 ? `${Math.round(level <= 1 ? level * 100 : level)}%` : "";
}

type PendingAction = "connect" | "disconnect" | "pair" | "cancel";

// turns a bluez error into a short line for the device row
function describeBluetoothError(err: unknown): string {
    const message = err instanceof GLib.Error ? err.message : String(err);
    if (/host is down|page-timeout/i.test(message)) {
        return "Not reachable: is it on and free?";
    }
    if (/profile-unavailable/i.test(message)) {
        return "No usable profile on the device";
    }
    if (/InProgress|in progress/i.test(message)) {
        return "Already in progress";
    }
    if (/NotReady/i.test(message)) {
        return "Bluetooth is not ready";
    }
    if (/AuthenticationFailed|AuthenticationRejected/i.test(message)) {
        return "Authentication failed";
    }
    if (/timeout|timed out/i.test(message)) {
        return "Timed out";
    }
    // drop the D-Bus prefix, e.g. "GDBus.Error:org.bluez.Error.Failed: "
    return message.replace(/^.*org\.bluez\.Error\.\w+:\s*/, "") || "Failed";
}

export class BluetoothDevices extends Gtk.Box {
    private pairedBox: Gtk.Box
    private foundBox: Gtk.Box
    private foundSection: Gtk.Box
    private scanButton: Gtk.Button
    private pairedItems: Map<string, DeviceRow> = new Map();
    private foundItems: Map<string, DeviceRow> = new Map();
    private deviceHandlers: Map<string, Array<number>> = new Map();
    // the device object each listed address belongs to: bluez replaces the
    // objects (suspend, bluetoothd or adapter restart), sometimes adding the
    // new one before the old one is removed
    private devices: Map<string, AstalBluetooth.Device> = new Map();
    private pairingTimers: Map<string, Timer> = new Map();
    // per address: the action running right now, and the last failure
    // (kept apart from the rows, which get rebuilt)
    private pending: Map<string, PendingAction> = new Map();
    private errors: Map<string, { text: string, detail: string, error: boolean }> = new Map();
    private errorTimers: Map<string, Timer> = new Map();
    private scanning: boolean = false

    private static readonly PAIRINGTIMEOUT = 30_000;
    private static readonly ERRORTIMEOUT = 8_000;

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });

        this.pairedBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.foundBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.foundSection = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, visible: false });
        this.foundSection.append(sectionLabel("Found"));
        this.foundSection.append(this.foundBox);

        this.scanButton = new Gtk.Button({ label: "Scan for devices", cssClasses: ["qs-pill"], halign: Gtk.Align.START });
        this.scanButton.connect("clicked", () => this.scanning ? this.stopScan() : this.startScan());

        this.append(sectionLabel("Paired"));
        this.append(this.pairedBox);
        this.append(this.scanButton);
        this.append(this.foundSection);

        this.refresh();
        bluetooth.connect("device-added", (_, device) => this.addDevice(device));
        bluetooth.connect("device-removed", (_, device) => this.removeDevice(device));
    }

    // rebuilds the lists from the devices bluez knows right now
    public refresh(): void {
        const current = bluetooth.get_devices();
        for (const [address, device] of [...this.devices]) {
            if (!current.includes(device)) {
                this.forgetDevice(address);
            }
        }
        for (const device of current) {
            this.addDevice(device);
        }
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
        const known = this.devices.get(device.address);
        if (known === device) {
            return;
        }
        if (known) {
            // a new object for an address already listed: drop the stale one
            this.forgetDevice(device.address);
        }
        this.devices.set(device.address, device);
        this.deviceHandlers.set(device.address, [
            device.connect("notify::paired", () => this.onPairedChanged(device)),
            device.connect("notify::connected", () => this.updateDeviceRow(device)),
            device.connect("notify::connecting", () => this.updateDeviceRow(device)),
            device.connect("notify::alias", () => this.placeDevice(device)),
            device.connect("notify::battery-percentage", () => this.updateDeviceRow(device)),
        ]);
        this.placeDevice(device);
    }

    private removeDevice(device: AstalBluetooth.Device) {
        // a late removal of a replaced object must not drop the new row
        if (this.devices.get(device.address) !== device) {
            return;
        }
        this.forgetDevice(device.address);
        this.clearPairingTimer(device.address);
        this.clearError(device.address);
        this.pending.delete(device.address);
    }

    // disconnects the handlers of the listed device and drops its row
    private forgetDevice(address: string) {
        const device = this.devices.get(address);
        for (const id of this.deviceHandlers.get(address) ?? []) {
            device?.disconnect(id);
        }
        this.deviceHandlers.delete(address);
        this.devices.delete(address);
        this.removeRow(address);
    }

    // a freshly paired device gets trusted and connected right away
    private onPairedChanged(device: AstalBluetooth.Device) {
        this.clearPairingTimer(device.address);
        if (this.pending.get(device.address) === "pair") {
            this.pending.delete(device.address);
        }
        if (device.paired) {
            this.clearError(device.address);
            device.set_trusted(true);
            this.run(device, "connect");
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
        const box = new Gtk.Box({ cssClasses: ["qs-line"], spacing: 4 });
        const name = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, valign: Gtk.Align.CENTER });
        name.append(new Gtk.Label({
            label: device.alias,
            tooltipText: device.alias,
            ellipsize: Pango.EllipsizeMode.END,
            xalign: 0,
        }));
        const status = new Gtk.Label({
            xalign: 0,
            visible: false,
            ellipsize: Pango.EllipsizeMode.END,
            cssClasses: ["qs-value"],
        });
        name.append(status);
        // a click on the row connects, disconnects or pairs, and cancels while it tries
        const button = new Gtk.Button({ child: name, hexpand: true, cssClasses: ["qs-row", "qs-click"] });
        const removeButton = iconButton("󰆴", paired ? "Forget device" : "Remove from list");

        button.connect("clicked", () => paired ? this.toggleConnection(device) : this.pairDevice(device));
        // removing unpairs a paired device, or drops a discovered one from bluez
        removeButton.connect("clicked", () => {
            try {
                bluetooth.get_adapter()?.remove_device(device);
            } catch (err) {
                print("removing", device.alias, "failed:", err);
            }
        });

        box.append(button);
        box.append(removeButton);
        return { box, button, status, paired };
    }

    // syncs the row with the device state
    private updateDeviceRow(device: AstalBluetooth.Device) {
        const row = this.pairedItems.get(device.address) ?? this.foundItems.get(device.address);
        if (!row) {
            return;
        }
        const pending = this.pending.get(device.address);
        const error = this.errors.get(device.address);
        const busy = row.paired ? pending !== undefined || device.connecting : pending === "pair" || pending === "cancel";
        // a click on a running connect or pairing cancels it
        const cancellable = busy && pending !== "cancel" && pending !== "disconnect";
        let state: string;
        if (pending === "cancel") state = "Cancelling…";
        else if (pending === "disconnect") state = "Disconnecting…";
        else if (busy) state = row.paired ? "Connecting…" : "Pairing…";
        else state = device.connected ? ["Connected", batteryText(device)].filter(Boolean).join(" · ") : "";
        row.button.set_tooltip_text(cancellable ? "Click to cancel" : busy ? null
            : !row.paired ? "Click to pair" : device.connected ? "Click to disconnect" : "Click to connect");

        // the line under the name: a failure wins over the plain state
        const statusText = busy ? state : error?.text ?? state;
        row.status.set_label(statusText);
        row.status.set_tooltip_text(error?.detail ?? null);
        row.status.set_visible(statusText !== "");
        if (error?.error) {
            row.status.add_css_class("bt-error");
        } else {
            row.status.remove_css_class("bt-error");
        }

        if (device.connected) {
            row.button.add_css_class("qs-row-active");
        } else {
            row.button.remove_css_class("qs-row-active");
        }
        if (busy) {
            row.button.add_css_class("qs-busy");
        } else {
            row.button.remove_css_class("qs-busy");
        }
    }

    private toggleConnection(device: AstalBluetooth.Device) {
        const pending = this.pending.get(device.address);
        if (pending === "connect" || (pending === undefined && device.connecting)) {
            this.cancelConnect(device);
            return;
        }
        if (pending !== undefined) {
            return;
        }
        this.run(device, device.connected ? "disconnect" : "connect");
    }

    // bluez has no call to cancel a connect: a disconnect aborts it, and the
    // connect then fails with br-connection-canceled
    private cancelConnect(device: AstalBluetooth.Device) {
        const address = device.address;
        this.pending.set(address, "cancel");
        this.updateDeviceRow(device);
        let call: Promise<void>;
        try {
            call = device.disconnect_device();
        } catch (err) {
            call = Promise.reject(err);
        }
        call.catch(err => {
            print("cancelling the connect of", device.alias, "failed:", err);
        }).finally(() => {
            if (this.pending.get(address) === "cancel") {
                this.pending.delete(address);
            }
            this.showError(address, "Cancelled", "", false);
            this.updateDeviceRow(this.devices.get(address) ?? device);
        });
    }

    // connects or disconnects, showing progress and any failure in the row
    private run(device: AstalBluetooth.Device, action: "connect" | "disconnect") {
        const address = device.address;
        if (this.pending.has(address)) {
            return;
        }
        this.clearError(address);
        this.pending.set(address, action);
        this.updateDeviceRow(device);

        let call: Promise<void>;
        try {
            call = action === "connect" ? device.connect_device() : device.disconnect_device();
        } catch (err) {
            call = Promise.reject(err);
        }
        call.then(() => {
            if (this.pending.get(address) === action) {
                this.pending.delete(address);
            }
        }).catch(err => {
            // cancelled from the row: cancelConnect reports it once the
            // disconnect is through
            if (this.pending.get(address) !== action) {
                return;
            }
            this.pending.delete(address);
            print(action, device.alias, "failed:", err);
            this.showError(address, describeBluetoothError(err), String(err));
        }).finally(() => {
            // the device object may have been replaced in the meantime
            this.updateDeviceRow(this.devices.get(address) ?? device);
        });
    }

    private pairDevice(device: AstalBluetooth.Device) {
        const address = device.address;
        if (this.pending.get(address) === "pair") {
            this.cancelPairing(device);
            return;
        }
        if (this.pending.has(address)) {
            return;
        }
        this.clearError(address);
        try {
            device.pair();
        } catch (err) {
            print("pairing", device.alias, "failed:", err);
            this.showError(address, describeBluetoothError(err), String(err));
            this.updateDeviceRow(device);
            return;
        }
        this.pending.set(address, "pair");
        // stop the busy animation if pairing never completes
        this.pairingTimers.set(address, timeout(BluetoothDevices.PAIRINGTIMEOUT, () => {
            this.pairingTimers.delete(address);
            if (this.pending.get(address) === "pair") {
                this.pending.delete(address);
                this.showError(address, "Pairing timed out", "");
            }
            this.updateDeviceRow(this.devices.get(address) ?? device);
        }));
        this.updateDeviceRow(device);
    }

    private cancelPairing(device: AstalBluetooth.Device) {
        const address = device.address;
        this.clearPairingTimer(address);
        this.pending.delete(address);
        try {
            device.cancel_pairing();
            this.showError(address, "Cancelled", "", false);
        } catch (err) {
            print("cancelling the pairing of", device.alias, "failed:", err);
            this.showError(address, describeBluetoothError(err), String(err));
        }
        this.updateDeviceRow(device);
    }

    private clearPairingTimer(address: string) {
        this.pairingTimers.get(address)?.cancel();
        this.pairingTimers.delete(address);
    }

    // shows a failure (red) or a plain notice under the device name for a few seconds
    private showError(address: string, text: string, detail: string, error: boolean = true) {
        this.clearError(address);
        this.errors.set(address, { text, detail: detail || text, error });
        this.errorTimers.set(address, timeout(BluetoothDevices.ERRORTIMEOUT, () => {
            this.errorTimers.delete(address);
            this.errors.delete(address);
            const device = this.devices.get(address);
            if (device) {
                this.updateDeviceRow(device);
            }
        }));
    }

    private clearError(address: string) {
        this.errorTimers.get(address)?.cancel();
        this.errorTimers.delete(address);
        this.errors.delete(address);
    }
}

// -------------------------------------------------------------------- audio

// the config folder may not exist yet on a fresh machine
function ensureParentDir(file: Gio.File) {
    try {
        file.get_parent()?.make_directory_with_parents(null);
    } catch (err) {
        if (!(err instanceof GLib.Error && err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))) {
            throw err;
        }
    }
}

// stores custom audio device names, keyed by endpointKey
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
        ensureParentDir(this.file);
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

// the audio devices hidden from the lists, by endpointKey
class HiddenAudioStore {
    private file: Gio.File = Gio.File.new_for_path(
        GLib.build_filenamev([GLib.get_user_config_dir(), "ags", "config", "audio-hidden.json"]));
    private hidden: Set<string> = new Set();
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
            const list = JSON.parse(new TextDecoder("utf-8").decode(contents));
            this.hidden = new Set(Array.isArray(list) ? list : []);
        } catch {
            this.hidden = new Set();
        }
    }

    public has(key: string): boolean {
        return this.hidden.has(key);
    }

    public async set(key: string, hidden: boolean): Promise<void> {
        if (hidden) {
            this.hidden.add(key);
        } else {
            this.hidden.delete(key);
        }
        this.emitter.emit("changed");
        ensureParentDir(this.file);
        await this.file.replace_contents_async(
            new TextEncoder().encode(JSON.stringify([...this.hidden].sort(), null, 2)),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null);
    }

    public emitter = new NameStoreEmitter();
}

export const hiddenAudio = new HiddenAudioStore();

// the stable key of an endpoint for stored names and hidden devices: the
// pipewire node.name (e.g. alsa_output.usb-...); the endpoint's own name is
// empty for most alsa devices and its id changes between sessions
export function endpointKey(endpoint: AstalWp.Endpoint): string {
    try {
        const nodeName = endpoint.get_pw_property("node.name");
        if (nodeName) {
            return nodeName;
        }
    } catch {
        // older AstalWp without get_pw_property
    }
    return endpoint.name ?? "";
}

// the name shown for an endpoint: the custom one, else its description
export function endpointName(endpoint: AstalWp.Endpoint | null): string {
    if (!endpoint) {
        return "No device";
    }
    return audioNames.get(endpointKey(endpoint)) ?? endpoint.description ?? endpoint.name ?? "Unknown";
}

// a row in an audio device list
interface AudioRow {
    box: Gtk.Box
    nameStack: Gtk.Stack
    nameLabel: Gtk.Label
    nameEntry: Gtk.Entry
    hideButton: Gtk.Button
    hidden: boolean
    handlers: Array<number>
}

// all outputs or inputs: click one to make it the default, the pencil renames
// it, the eye hides it; hidden ones sit in a collapsed section to bring back
export class AudioDevices extends Gtk.Box {
    private list: Gtk.Box
    private hiddenList: Gtk.Box
    private hiddenSection: Gtk.Box
    private hiddenArrow = new IconLabel("", { cssClasses: ["qs-fold"], widthRequest: 12 })
    private hiddenLabel = new Gtk.Label()
    private hiddenToggle: Gtk.Button
    private hiddenRevealer: Gtk.Revealer
    private rows: Map<number, AudioRow> = new Map();
    private endpoints: Map<number, AstalWp.Endpoint> = new Map();

    constructor(kind: "speaker" | "microphone") {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.hiddenList = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.hiddenRevealer = new Gtk.Revealer({ child: this.hiddenList, revealChild: false });
        this.hiddenToggle = new Gtk.Button({ cssClasses: ["qs-small-button", "qs-section"], halign: Gtk.Align.START });
        const folded = new Gtk.Box({ spacing: 8 });
        folded.append(this.hiddenArrow);
        folded.append(this.hiddenLabel);
        this.hiddenToggle.set_child(folded);
        this.hiddenToggle.connect("clicked", () => {
            this.hiddenRevealer.set_reveal_child(!this.hiddenRevealer.get_reveal_child());
            this.syncHiddenSection();
        });
        this.hiddenSection = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, visible: false });
        this.hiddenSection.append(this.hiddenToggle);
        this.hiddenSection.append(this.hiddenRevealer);
        this.append(this.list);
        this.append(this.hiddenSection);

        // load custom names and hidden devices before listing, so rows start right
        Promise.allSettled([audioNames.ready, hiddenAudio.ready]).finally(() => {
            const endpoints = kind === "speaker" ? audio.get_speakers() : audio.get_microphones();
            for (const endpoint of endpoints ?? []) {
                this.addEndpoint(endpoint);
            }
            audio.connect(`${kind}-added`, (_: unknown, endpoint: AstalWp.Endpoint) => this.addEndpoint(endpoint));
            audio.connect(`${kind}-removed`, (_: unknown, endpoint: AstalWp.Endpoint) => this.removeEndpoint(endpoint));
            hiddenAudio.emitter.connect("changed", () => {
                for (const endpoint of this.endpoints.values()) {
                    this.placeRow(endpoint);
                }
            });
        });
    }

    // closes the hidden section, e.g. when the panel closes
    public collapseHidden() {
        this.hiddenRevealer.set_reveal_child(false);
        this.syncHiddenSection();
    }

    // puts the row into the visible or the hidden list
    private placeRow(endpoint: AstalWp.Endpoint) {
        const row = this.rows.get(endpoint.id);
        if (!row) {
            return;
        }
        const key = endpointKey(endpoint);
        // the one in use stays visible, or the page would be empty
        const hidden = key !== "" && hiddenAudio.has(key) && !endpoint.is_default;
        if (row.box.get_parent() && row.hidden === hidden) {
            return;
        }
        (row.box.get_parent() as Gtk.Box | null)?.remove(row.box);
        row.hidden = hidden;
        (hidden ? this.hiddenList : this.list).append(row.box);
        row.hideButton.set_label(hidden ? "󰈈" : "󰈉");
        row.hideButton.set_tooltip_text(hidden ? "Show device" : "Hide device");
        this.syncHiddenSection();
    }

    private syncHiddenSection() {
        let count = 0;
        for (const row of this.rows.values()) {
            if (row.hidden) {
                count++;
            }
        }
        this.hiddenSection.set_visible(count > 0);
        const arrow = this.hiddenRevealer.get_reveal_child() ? "\u{F0140}" : "\u{F0142}";
        this.hiddenArrow.set_label(arrow);
        this.hiddenLabel.set_label(`Hidden (${count})`);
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
            endpoint.connect("notify::is-default", () => {
                this.placeRow(endpoint);
                this.updateRow(endpoint);
            }),
            endpoint.connect("notify::description", () => this.updateRow(endpoint)),
        ];
        this.rows.set(endpoint.id, row);
        this.endpoints.set(endpoint.id, endpoint);
        this.placeRow(endpoint);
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
        (row.box.get_parent() as Gtk.Box | null)?.remove(row.box);
        this.rows.delete(endpoint.id);
        this.endpoints.delete(endpoint.id);
        this.syncHiddenSection();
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

        // hiding is keyed by endpointKey, so it survives replugging and restarts
        const hideButton = iconButton("󰈉", "Hide device");
        const key = endpointKey(endpoint);
        hideButton.set_sensitive(key !== "");
        hideButton.connect("clicked", () => {
            if (key !== "") {
                hiddenAudio.set(key, !hiddenAudio.has(key))
                    .catch(err => print("saving hidden audio devices failed:", err));
            }
        });

        box.append(nameStack);
        box.append(renameButton);
        box.append(hideButton);
        // only on the row under the pointer, or reached with Tab: at rest the
        // name has the whole row
        const pointer = new Gtk.EventControllerMotion();
        const focus = new Gtk.EventControllerFocus();
        const sync = () => {
            const visible = pointer.containsPointer || focus.containsFocus;
            for (const button of [renameButton, hideButton]) button.set_visible(visible);
        };
        pointer.connect("notify::contains-pointer", sync);
        focus.connect("notify::contains-focus", sync);
        box.add_controller(pointer);
        box.add_controller(focus);
        sync();
        return { box, nameStack, nameLabel, nameEntry, hideButton, hidden: false, handlers: [] };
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
        row.nameEntry.set_text(audioNames.get(endpointKey(endpoint)) ?? "");
        row.nameStack.set_visible_child_name("entry");
        row.nameEntry.grab_focus();
    }

    private saveRename(endpoint: AstalWp.Endpoint, name: string) {
        const key = endpointKey(endpoint);
        if (key !== "") {
            audioNames.set(key, name.trim())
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
