// VPN page of the quick settings panel, through NetworkManager: add a WireGuard
// (.conf) or OpenVPN (.ovpn) file, connect, disconnect and remove. Connections
// made by the eduVPN app show up as well, the app renews and removes those.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import AstalNetwork from "gi://AstalNetwork?version=0.1";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import NM from "gi://NM?version=1.0";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";
import { clearBox, sectionLabel } from "../ui";
import { iconButton } from "../iconLabel";
import { checkVpnFile, interfaceName } from "./vpnfile";

export const VPN_ICON = "\u{F0582}";

const EDUVPN = "eduVPN";
const MULLVAD_INTERFACE = "/sys/class/net/wg0-mullvad";
// how long a WireGuard server has to answer, in seconds
const ANSWER_TIME = 8;
// a VPN file is a few KB
const MAX_FILE_SIZE = 1024 * 1024;

const client: NM.Client = AstalNetwork.get_default().get_client();

const errorText = (err: unknown) => err instanceof Error || err instanceof GLib.Error ? err.message : String(err);

function connections(): NM.RemoteConnection[] {
    return client.get_connections()
        .filter(connection => ["wireguard", "vpn"].includes(connection.get_connection_type() ?? ""))
        // not the tunnels of other programs (Mullvad), which NetworkManager only watches
        .filter(connection => (connection.get_flags() & NM.SettingsConnectionFlags.EXTERNAL) === 0);
}

function activeOf(connection: NM.RemoteConnection): NM.ActiveConnection | null {
    return client.get_active_connections().find(active =>
        active.get_uuid() === connection.get_uuid()
        && active.get_state() <= NM.ActiveConnectionState.ACTIVATED) ?? null;
}

const lastUsed = (connection: NM.RemoteConnection) => Number(connection.get_setting_connection()?.get_timestamp() ?? 0);

// OpenVPN with a user name and password
function needsPassword(connection: NM.RemoteConnection): boolean {
    return connection.get_setting_vpn()?.get_data_item("connection-type")?.startsWith("password") ?? false;
}

// nmcli with the secrets on stdin: arguments are visible to every process
function nmcliWithSecrets(args: string[], secrets: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const process = Gio.Subprocess.new(["nmcli", ...args],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
        process.communicate_utf8_async(secrets, null, (_process, result) => {
            try {
                const [, , stderr] = process.communicate_utf8_finish(result);
                process.get_successful() ? resolve() : reject(new Error(stderr?.trim() || "nmcli failed"));
            } catch (err) {
                reject(err);
            }
        });
    });
}

// WireGuard has no "connected": the interface is up even when the server is
// gone or doesn't know the key any more. So send something and see whether
// any byte comes back (the answer to the handshake counts)
async function wireguardAnswers(connection: NM.RemoteConnection): Promise<boolean> {
    const name = connection.get_interface_name();
    const wireguard = connection.get_setting_by_name("wireguard") as NM.SettingWireGuard | null;
    if (!name || !wireguard || wireguard.get_peers_len() === 0) return true;
    // an address that goes through the tunnel
    const range = (wireguard.get_peer(0) as any).get_allowed_ip(0, null);
    const [allowed] = String(Array.isArray(range) ? range[0] : range).split("/");
    const target = allowed === "0.0.0.0" ? "1.1.1.1" : allowed === "::" ? "2606:4700:4700::1111" : allowed.replace(/\.0$/, ".1");
    const script = `
        ping -q -c ${ANSWER_TIME} -W 1 -I "$1" "$2" >/dev/null 2>&1 &
        for _ in $(seq ${ANSWER_TIME * 2}); do
            if [ "$(cat "/sys/class/net/$1/statistics/rx_bytes")" -gt 0 ]; then kill $! 2>/dev/null; echo yes; exit; fi
            sleep 0.5
        done
        echo no`;
    return (await execAsync(["bash", "-c", script, "vpn", name, target])).trim() === "yes";
}

// adds the file to NetworkManager, returns the connection's name
export async function importVpnFile(path: string): Promise<string> {
    const file = Gio.File.new_for_path(path);
    const info = file.query_info("standard::size,standard::type", Gio.FileQueryInfoFlags.NONE, null);
    if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > MAX_FILE_SIZE) throw new Error("Not a VPN file");
    const fileName = file.get_basename() ?? "";
    const [, bytes] = file.load_contents(null);
    const check = checkVpnFile(fileName, new TextDecoder().decode(bytes));
    if (!check.ok) throw new Error(check.problem);
    if (!client.get_nm_running()) throw new Error("NetworkManager isn't running");

    const taken = client.get_connections().flatMap(connection => [connection.get_id() ?? "", connection.get_interface_name() ?? ""]);
    const name = interfaceName(fileName, [...taken, ...client.get_devices().map(device => device.get_iface() ?? "")]);

    let connection: NM.Connection;
    if (check.kind === "wireguard") {
        // the importer takes the interface's name from the file's: read a copy
        // with a valid one, in memory and only readable by the user
        const dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), `vpn-${NM.utils_uuid_generate()}`]);
        if (GLib.mkdir_with_parents(dir, 0o700) !== 0) throw new Error("Couldn't make a temporary folder");
        const copy = Gio.File.new_for_path(GLib.build_filenamev([dir, `${name}.conf`]));
        try {
            copy.replace_contents(bytes, null, false, Gio.FileCreateFlags.PRIVATE, null);
            connection = NM.conn_wireguard_import(copy.get_path()!);
        } finally {
            if (copy.query_exists(null)) copy.delete(null);
            GLib.rmdir(dir);
        }
    } else {
        // from its own place: certificates can be files next to it
        const plugin = NM.VpnPluginInfo.list_load().find((info: NM.VpnPluginInfo) => info.get_name() === "openvpn");
        const editor = plugin?.load_editor_plugin();
        if (!editor) throw new Error("OpenVPN isn't installed for NetworkManager (networkmanager-openvpn)");
        connection = editor.import(path);
        // the importer leaves out what the keyfile needs: uuid and type
        connection.normalize(null);
    }
    const setting = connection.get_setting_connection()!;
    setting.id = name;
    // NetworkManager would connect right away, and after every start
    setting.autoconnect = false;
    if (!setting.uuid) setting.uuid = NM.utils_uuid_generate();

    await new Promise<void>((resolve, reject) => {
        client.add_connection_async(connection, true, null, (_client, result) => {
            try {
                client.add_connection_finish(result);
                resolve();
            } catch (err) {
                reject(err);
            }
        });
    });
    return name;
}

export class VpnConnections extends Gtk.Box {
    private list: Gtk.Box
    private status: Gtk.Label
    private mullvad: Gtk.Label
    private busy: string | null = null
    // the connection whose password is being typed, the list waits until it's done
    private asking: string | null = null
    private errors: Map<string, string> = new Map()
    private watched: Set<NM.ActiveConnection> = new Set()

    // onChange: state for the tile. onPage: closes the panel for the file
    // dialog and opens this page again afterwards
    constructor(private onChange: (on: boolean, sub: string) => void, private onPage: (open: boolean) => void) {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });

        this.mullvad = new Gtk.Label({
            label: "Mullvad is connected. Disconnect it first, two VPNs get in each other's way",
            cssClasses: ["qs-value", "wifi-error"], xalign: 0, wrap: true, maxWidthChars: 36, visible: false,
        });
        this.append(this.mullvad);
        this.append(sectionLabel("Connections"));
        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.append(this.list);

        this.status = new Gtk.Label({ cssClasses: ["qs-value"], xalign: 0, wrap: true, maxWidthChars: 36, visible: false });
        this.append(this.status);
        const add = new Gtk.Button({ label: "Add file…", cssClasses: ["qs-pill"], halign: Gtk.Align.START, tooltipText: "WireGuard (.conf) or OpenVPN (.ovpn)" });
        add.connect("clicked", () => this.pickFile());
        this.append(add);

        for (const signal of ["connection-added", "connection-removed", "active-connection-added", "active-connection-removed", "notify::nm-running"]) {
            client.connect(signal, () => this.refresh());
        }
        this.refresh();
    }

    // called when the page opens
    public open() {
        this.mullvad.set_visible(GLib.file_test(MULLVAD_INTERFACE, GLib.FileTest.EXISTS));
        this.refresh();
    }

    public close() {
        this.asking = null;
        this.errors.clear();
        this.showStatus(null);
        this.refresh();
    }

    // the connection that is being tried: up, but nobody knows yet whether it works
    public get connecting(): string | null {
        return this.busy;
    }

    // the tile's icon: everything off, or the last used one on.
    // False if that needs the page (nothing there yet, or a password to type)
    public togglePower(): boolean {
        const all = this.sorted();
        const active = all.filter(connection => activeOf(connection));
        if (active.length > 0) {
            for (const connection of active) this.disconnectFrom(connection);
            return true;
        }
        if (all.length === 0 || needsPassword(all[0])) return false;
        this.connectTo(all[0]);
        return true;
    }

    // ags request vpn add <file>, and the file dialog
    public async addFile(path: string): Promise<string> {
        try {
            const name = await importVpnFile(path);
            this.showStatus(`Added ${name}`);
            return `added ${name}`;
        } catch (err) {
            this.showStatus(errorText(err), true);
            return `failed: ${errorText(err)}`;
        }
    }

    private pickFile() {
        const filter = new Gtk.FileFilter({ name: "VPN files (.conf, .ovpn)" });
        filter.add_suffix("conf");
        filter.add_suffix("ovpn");
        const filters = new Gio.ListStore({ itemType: Gtk.FileFilter.$gtype });
        filters.append(filter);
        const dialog = new Gtk.FileDialog({ title: "Add a VPN file", filters });
        // the panel would cover the dialog
        this.onPage(false);
        dialog.open(null, null, async (_dialog, result) => {
            let path: string | null = null;
            try {
                path = dialog.open_finish(result)?.get_path() ?? null;
            } catch {
                // closed without a file
            }
            this.onPage(true);
            if (path) await this.addFile(path);
        });
    }

    private showStatus(text: string | null, error = false) {
        this.status.set_visible(text !== null);
        this.status.set_label(text ?? "");
        this.status.set_css_classes(error ? ["qs-value", "wifi-error"] : ["qs-value"]);
    }

    // connected first, then the last used
    private sorted(): NM.RemoteConnection[] {
        const rank = (connection: NM.RemoteConnection) => activeOf(connection) ? 1 : 0;
        return connections().sort((a, b) => rank(b) - rank(a) || lastUsed(b) - lastUsed(a));
    }

    private refresh() {
        // an active connection tells about its state itself
        const actives = client.get_active_connections();
        for (const active of actives) {
            if (this.watched.has(active)) continue;
            this.watched.add(active);
            active.connect("notify::state", () => this.refresh());
        }
        for (const active of this.watched) {
            if (!actives.includes(active)) this.watched.delete(active);
        }

        const all = this.sorted();
        const busy = all.find(connection => connection.get_uuid() === this.busy);
        const on = all.find(connection => activeOf(connection)?.get_state() === NM.ActiveConnectionState.ACTIVATED);
        const failed = all.some(connection => this.errors.has(connection.get_uuid()!));
        this.onChange(on !== undefined && !busy, !client.get_nm_running() ? "Unavailable"
            : busy ? "Connecting…" : on ? on.get_id() ?? "On" : failed ? "Failed" : all.length === 0 ? "Add a file" : "Off");

        if (this.asking) return;
        clearBox(this.list);
        if (all.length === 0) {
            this.list.append(new Gtk.Label({
                label: client.get_nm_running() ? "No VPN yet" : "NetworkManager isn't running", cssClasses: ["qs-value"], xalign: 0,
            }));
        }
        for (const connection of all) this.list.append(this.row(connection));
    }

    private row(connection: NM.RemoteConnection): Gtk.Box {
        const uuid = connection.get_uuid()!;
        const connected = activeOf(connection) !== null && this.busy !== uuid;
        const error = this.errors.get(uuid);
        const wrapper = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
        const busy = this.busy === uuid;
        // a click on the row connects, or disconnects the connected one
        const name = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, valign: Gtk.Align.CENTER });
        name.append(new Gtk.Label({ label: connection.get_id() ?? "", xalign: 0, ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 28 }));
        const kind = connection.get_connection_type() === "wireguard" ? "WireGuard"
            : connection.get_setting_vpn()?.get_service_type()?.endsWith(".openvpn") ? "OpenVPN" : "VPN";
        name.append(new Gtk.Label({
            label: busy ? "Connecting…" : error ?? (connected ? `Connected · ${kind}` : kind), xalign: 0, wrap: true, maxWidthChars: 34,
            cssClasses: error && !busy ? ["qs-value", "wifi-error"] : ["qs-value"],
        }));
        const button = new Gtk.Button({
            child: name, hexpand: true, cssClasses: ["qs-row", "qs-click"], sensitive: this.busy === null,
            tooltipText: connected ? "Click to disconnect" : "Click to connect",
        });
        if (connected) button.add_css_class("qs-row-active");
        if (busy) button.add_css_class("qs-busy");
        button.connect("clicked", () => {
            if (connected) this.disconnectFrom(connection);
            else if (needsPassword(connection)) this.askPassword(wrapper, connection);
            else this.connectTo(connection);
        });
        const row = new Gtk.Box({ spacing: 4 });
        row.append(button);
        // the eduVPN app makes and removes its own
        if (connection.get_id() !== EDUVPN && !busy) {
            const remove = iconButton("󰆴", { tooltipText: "Remove this VPN", cssClasses: ["qs-small-button"], valign: Gtk.Align.CENTER });
            remove.connect("clicked", () => this.remove_(connection));
            row.append(remove);
        }
        wrapper.append(row);
        return wrapper;
    }

    private askPassword(wrapper: Gtk.Box, connection: NM.RemoteConnection) {
        if (this.asking) return;
        this.asking = connection.get_uuid();
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["wifi-password"] });
        const user = new Gtk.Entry({
            placeholderText: "User name", hexpand: true, cssClasses: ["auth-entry"],
            text: connection.get_setting_vpn()?.get_data_item("username") ?? "",
        });
        const password = new Gtk.PasswordEntry({ placeholderText: "Password", showPeekIcon: true, hexpand: true, cssClasses: ["auth-entry"] });
        const done = () => {
            this.asking = null;
            this.refresh();
        };
        const submit = () => {
            if (!user.get_text() || !password.get_text()) return;
            const login = { user: user.get_text(), password: password.get_text() };
            this.asking = null;
            this.connectTo(connection, login);
        };
        user.connect("activate", () => password.grab_focus());
        password.connect("activate", submit);
        const buttons = new Gtk.Box({ spacing: 6, halign: Gtk.Align.END });
        const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["qs-pill"] });
        cancel.connect("clicked", done);
        const ok = new Gtk.Button({ label: "Connect", cssClasses: ["qs-pill"] });
        ok.connect("clicked", submit);
        buttons.append(cancel);
        buttons.append(ok);
        box.append(user);
        box.append(password);
        box.append(buttons);
        wrapper.append(box);
        (user.get_text() ? password : user).grab_focus();
    }

    private async connectTo(connection: NM.RemoteConnection, login?: { user: string, password: string }) {
        if (this.busy) return;
        const uuid = connection.get_uuid()!;
        this.busy = uuid;
        this.errors.delete(uuid);
        this.refresh();
        try {
            // one at a time
            for (const other of connections()) {
                if (other.get_uuid() !== uuid && activeOf(other)) await execAsync(["nmcli", "connection", "down", "uuid", other.get_uuid()!]);
            }
            const up = ["--wait", "30", "connection", "up", "uuid", uuid];
            if (login) {
                await execAsync(["nmcli", "connection", "modify", "uuid", uuid, "+vpn.data", `username=${login.user}`]);
                await nmcliWithSecrets([...up, "passwd-file", "/dev/stdin"], `vpn.secrets.password:${login.password}\n`);
            } else {
                await execAsync(["nmcli", ...up]);
            }
            if (connection.get_connection_type() === "wireguard" && !await wireguardAnswers(connection)) {
                // not left on: with everything going into a dead tunnel there is no internet
                await execAsync(["nmcli", "connection", "down", "uuid", uuid]);
                this.errors.set(uuid, "The server doesn't answer. Expired? Add a new file");
            }
        } catch (err) {
            print("vpn: connecting to", connection.get_id(), "failed:", errorText(err));
            const timedOut = errorText(err).includes("Timeout expired");
            this.errors.set(uuid, timedOut ? "The server doesn't answer" : login ? "Couldn't connect, wrong password?" : "Couldn't connect");
            // after a timeout NetworkManager would keep trying
            if (activeOf(connection)) await this.disconnectFrom(connection);
        }
        this.busy = null;
        this.refresh();
    }

    private async disconnectFrom(connection: NM.RemoteConnection) {
        try {
            await execAsync(["nmcli", "connection", "down", "uuid", connection.get_uuid()!]);
        } catch (err) {
            print("vpn: disconnecting", connection.get_id(), "failed:", errorText(err));
        }
        this.refresh();
    }

    // (Gtk.Box has a remove() already)
    private async remove_(connection: NM.RemoteConnection) {
        try {
            await execAsync(["nmcli", "connection", "delete", "uuid", connection.get_uuid()!]);
        } catch (err) {
            this.errors.set(connection.get_uuid()!, "Couldn't remove it");
            print("vpn: removing", connection.get_id(), "failed:", errorText(err));
        }
        this.refresh();
    }
}

GObject.registerClass({ GTypeName: "VpnConnections" }, VpnConnections);
