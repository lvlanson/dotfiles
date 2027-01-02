// Which VPNs are up, no matter what started them: files added in the VPN page,
// the eduVPN app, Mullvad, ... NetworkManager sees the tunnel interfaces of
// other programs too, it only doesn't manage them.
import AstalNetwork from "gi://AstalNetwork?version=0.1";
import NM from "gi://NM?version=1.0";

export interface ActiveVpn {
    name: string
    uuid: string | null
}

// names for interfaces of programs that don't use NetworkManager
const PROGRAMS: Array<[RegExp, string]> = [[/mullvad/i, "Mullvad"], [/^tailscale/i, "Tailscale"]];

const client: NM.Client = AstalNetwork.get_default().get_client();

// WireGuard, or a tun device. Not tap: those are the network cards of virtual machines
function isTunnel(device: NM.Device): boolean {
    const type = device.get_device_type();
    return type === NM.DeviceType.WIREGUARD
        || (type === NM.DeviceType.TUN && (device as NM.DeviceTun).get_mode() === "tun");
}

export function activeVpns(): ActiveVpn[] {
    const vpns: ActiveVpn[] = [];
    const interfaces = new Set<string>();
    // OpenVPN and other plugins: their tun device has a connection of its own, count it once
    for (const active of client.get_active_connections()) {
        if (!active.get_vpn() || active.get_state() !== NM.ActiveConnectionState.ACTIVATED) continue;
        vpns.push({ name: active.get_id() ?? "VPN", uuid: active.get_uuid() });
        const address = active.get_ip4_config()?.get_addresses()[0]?.get_address();
        for (const device of client.get_devices()) {
            if (address && device.get_ip4_config()?.get_addresses().some(other => other.get_address() === address)) {
                interfaces.add(device.get_iface() ?? "");
            }
        }
    }
    for (const device of client.get_devices()) {
        const name = device.get_iface() ?? "";
        if (!isTunnel(device) || device.get_state() !== NM.DeviceState.ACTIVATED || interfaces.has(name)) continue;
        const active = device.get_active_connection();
        vpns.push({
            name: PROGRAMS.find(([pattern]) => pattern.test(name))?.[1] ?? active?.get_id() ?? name,
            uuid: active?.get_uuid() ?? null,
        });
    }
    return vpns;
}

// calls back whenever a VPN may have come up or gone down
export function watchVpns(callback: () => void) {
    const watched = new WeakSet<object>();
    const sync = () => {
        for (const object of [...client.get_devices(), ...client.get_active_connections()]) {
            if (watched.has(object)) continue;
            watched.add(object);
            object.connect("notify::state", callback);
        }
        callback();
    };
    for (const signal of ["device-added", "device-removed", "active-connection-added", "active-connection-removed", "notify::nm-running"]) {
        client.connect(signal, sync);
    }
    sync();
}
