// Wi-Fi page of the quick settings panel, through NetworkManager (AstalNetwork):
// switch Wi-Fi on / off, scan, connect (asks for the password of a secured
// network that isn't saved yet), disconnect, and forget saved networks.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import AstalNetwork from "gi://AstalNetwork?version=0.1";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";
import { iconButton } from "../iconLabel";

export const network = AstalNetwork.get_default();

const STRENGTH_ICONS = ["󰤯", "󰤟", "󰤢", "󰤥", "󰤨"];
export const WIFI_OFF = "󰤮";

export function strengthIcon(strength: number): string {
    return STRENGTH_ICONS[Math.min(4, Math.max(0, Math.floor(strength / 20)))];
}

// the Wi-Fi device, null without an adapter or without NetworkManager
export function wifiDevice(): AstalNetwork.Wifi | null {
    const wifi = network.get_wifi();
    return wifi && wifi.get_device() ? wifi : null;
}

function sectionLabel(text: string): Gtk.Label {
    return new Gtk.Label({ label: text, halign: Gtk.Align.START, cssClasses: ["qs-section"] });
}

export class WifiNetworks extends Gtk.Box {
    private toggle: Gtk.Switch
    private list: Gtk.Box
    private status: Gtk.Label
    private heading: Gtk.Label
    private scanButton: Gtk.Button
    private updating = false
    // the network whose password is being typed, the list waits until it's done
    private asking: string | null = null
    private busy: string | null = null
    private errors: Map<string, string> = new Map()
    private bound: AstalNetwork.Wifi | null = null

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });

        const top = new Gtk.Box({ spacing: 12, cssClasses: ["qs-row"] });
        top.append(new Gtk.Label({ label: "Wi-Fi", xalign: 0, hexpand: true }));
        this.toggle = new Gtk.Switch({ valign: Gtk.Align.CENTER, cssClasses: ["qs-switch"] });
        this.toggle.connect("notify::active", () => {
            if (!this.updating) wifiDevice()?.set_enabled(this.toggle.get_active());
        });
        top.append(this.toggle);
        this.append(top);

        this.status = new Gtk.Label({ cssClasses: ["qs-value"], xalign: 0, wrap: true, visible: false });
        this.append(this.status);

        this.heading = sectionLabel("NETWORKS");
        this.append(this.heading);
        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        this.append(this.list);

        this.scanButton = new Gtk.Button({ label: "Scan", cssClasses: ["qs-pill"], halign: Gtk.Align.START });
        this.scanButton.connect("clicked", () => wifiDevice()?.scan());
        this.append(this.scanButton);

        network.connect("notify::wifi", () => this.bind());
        this.bind();
    }

    // NetworkManager can start (or the adapter appear) after ags
    private bind() {
        const wifi = network.get_wifi();
        if (wifi && wifi !== this.bound) {
            this.bound = wifi;
            for (const prop of ["enabled", "access-points", "active-access-point", "scanning", "state", "device"]) {
                wifi.connect(`notify::${prop}`, () => this.refresh());
            }
        }
        this.refresh();
    }

    // called when the page opens
    public open() {
        const wifi = wifiDevice();
        if (wifi?.get_enabled()) wifi.scan();
        this.refresh();
    }

    public close() {
        this.asking = null;
        this.errors.clear();
    }

    public refresh() {
        const wifi = wifiDevice();
        this.updating = true;
        this.toggle.set_active(wifi?.get_enabled() ?? false);
        this.toggle.set_sensitive(wifi !== null);
        this.updating = false;

        if (!wifi) {
            this.showStatus("No Wi-Fi adapter, or NetworkManager isn't running");
            this.clearList();
            this.scanButton.set_visible(false);
            return;
        }
        this.scanButton.set_visible(wifi.get_enabled());
        this.scanButton.set_label(wifi.get_scanning() ? "Scanning…" : "Scan");
        if (!wifi.get_enabled()) {
            this.showStatus("Wi-Fi is off");
            this.clearList();
            return;
        }
        this.showStatus(null);
        if (this.asking) return;
        this.fillList(wifi);
    }

    private showStatus(text: string | null) {
        this.status.set_visible(text !== null);
        this.heading.set_visible(text === null);
        if (text) this.status.set_label(text);
    }

    private clearList() {
        let child = this.list.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.list.remove(child);
            child = next;
        }
    }

    // one row per network name (the strongest access point), connected first,
    // then saved ones, then by signal
    private fillList(wifi: AstalNetwork.Wifi) {
        const active = wifi.get_active_access_point();
        const best = new Map<string, AstalNetwork.AccessPoint>();
        for (const ap of wifi.get_access_points()) {
            const ssid = ap.get_ssid();
            if (!ssid) continue;
            const known = best.get(ssid);
            if (!known || ap.get_strength() > known.get_strength()) best.set(ssid, ap);
        }
        const saved = (ap: AstalNetwork.AccessPoint) => ap.get_connections().length > 0;
        const rank = (ap: AstalNetwork.AccessPoint) =>
            (ap.get_ssid() === active?.get_ssid() ? 2 : 0) + (saved(ap) ? 1 : 0);
        const aps = [...best.values()].sort((a, b) => rank(b) - rank(a) || b.get_strength() - a.get_strength());

        this.clearList();
        if (aps.length === 0) {
            this.list.append(new Gtk.Label({ label: wifi.get_scanning() ? "Looking for networks…" : "No networks found", cssClasses: ["qs-value"], xalign: 0 }));
        }
        for (const ap of aps) {
            this.list.append(this.row(wifi, ap, ap.get_ssid() === active?.get_ssid(), saved(ap)));
        }
    }

    private row(wifi: AstalNetwork.Wifi, ap: AstalNetwork.AccessPoint, connected: boolean, saved: boolean): Gtk.Box {
        const ssid = ap.get_ssid() ?? "";
        const wrapper = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
        const box = new Gtk.Box({ spacing: 8, cssClasses: connected ? ["qs-row", "qs-row-active"] : ["qs-row"] });
        box.append(new Gtk.Label({ label: strengthIcon(ap.get_strength()), cssClasses: ["wifi-strength"] }));
        const name = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, valign: Gtk.Align.CENTER });
        name.append(new Gtk.Label({ label: ssid, xalign: 0, ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 22 }));
        const detail = connected ? "Connected" : this.errors.get(ssid) ?? (saved ? "Saved" : "");
        if (detail) name.append(new Gtk.Label({ label: detail, xalign: 0, cssClasses: this.errors.has(ssid) ? ["qs-value", "wifi-error"] : ["qs-value"] }));
        box.append(name);
        if (ap.get_requires_password()) box.append(new Gtk.Label({ label: "󰌾", cssClasses: ["qs-value"], tooltipText: "Secured" }));

        if (saved) {
            const forget = iconButton("󰆴", { tooltipText: "Forget this network", cssClasses: ["qs-small-button"], valign: Gtk.Align.CENTER });
            forget.connect("clicked", () => this.forget(ap));
            box.append(forget);
        }
        const action = new Gtk.Button({ label: connected ? "Disconnect" : "Connect", cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER });
        if (this.busy === ssid) {
            action.set_label("Connecting…");
            action.add_css_class("qs-busy");
        }
        action.connect("clicked", () => {
            if (connected) {
                wifi.deactivate_connection(null);
            } else if (ap.get_requires_password() && !saved) {
                this.askPassword(wrapper, ap);
            } else {
                this.connectTo(ap, null);
            }
        });
        box.append(action);
        wrapper.append(box);
        return wrapper;
    }

    private askPassword(wrapper: Gtk.Box, ap: AstalNetwork.AccessPoint) {
        if (this.asking === ap.get_ssid()) return;
        this.asking = ap.get_ssid();
        this.refresh();
        const box = new Gtk.Box({ spacing: 6, cssClasses: ["wifi-password"] });
        const entry = new Gtk.PasswordEntry({ placeholderText: "Password", showPeekIcon: true, hexpand: true, cssClasses: ["auth-entry"] });
        const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["qs-pill"] });
        const ok = new Gtk.Button({ label: "Connect", cssClasses: ["qs-pill"] });
        const submit = () => {
            const password = entry.get_text();
            if (!password) return;
            this.asking = null;
            this.connectTo(ap, password);
        };
        entry.connect("activate", submit);
        ok.connect("clicked", submit);
        cancel.connect("clicked", () => {
            this.asking = null;
            this.refresh();
        });
        box.append(entry);
        box.append(cancel);
        box.append(ok);
        wrapper.append(box);
        entry.grab_focus();
    }

    private async connectTo(ap: AstalNetwork.AccessPoint, password: string | null) {
        const ssid = ap.get_ssid() ?? "";
        this.busy = ssid;
        this.errors.delete(ssid);
        this.refresh();
        try {
            await ap.activate(password);
        } catch (err) {
            print("wifi: connecting to", ssid, "failed:", err);
            this.errors.set(ssid, password ? "Couldn't connect, wrong password?" : "Couldn't connect");
        }
        this.busy = null;
        this.refresh();
    }

    // removes the saved profiles of the network (password included)
    private async forget(ap: AstalNetwork.AccessPoint) {
        for (const connection of ap.get_connections()) {
            try {
                await execAsync(["nmcli", "connection", "delete", "uuid", (connection as any).get_uuid()]);
            } catch (err) {
                print("wifi: forgetting", ap.get_ssid(), "failed:", err);
            }
        }
        this.refresh();
    }
}

GObject.registerClass({ GTypeName: "WifiNetworks" }, WifiNetworks);
