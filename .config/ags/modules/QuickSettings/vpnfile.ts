// Checks a VPN file before it is imported: WireGuard (.conf) or OpenVPN (.ovpn).
// Files with commands in them are refused: wg-quick and openvpn run those as
// root. No GTK or GLib in here, so it can be tested on its own.

export type VpnKind = "wireguard" | "openvpn";

export type VpnFileCheck =
    | { ok: true, kind: VpnKind, server: string }
    | { ok: false, problem: string };

const WG_COMMANDS = ["preup", "postup", "predown", "postdown"];

// directives that run a program, load code or read more config
const OVPN_COMMANDS = [
    "up", "down", "route-up", "route-pre-down", "ipchange", "tls-verify", "auth-user-pass-verify",
    "client-connect", "client-disconnect", "client-crresponse", "learn-address", "tls-crypt-v2-verify",
    "dns-updown", "plugin", "engine", "providers", "pkcs11-providers", "iproute", "config",
];

const fail = (problem: string): VpnFileCheck => ({ ok: false, problem });

// 32 bytes in base64
const isKey = (text: string | undefined) => /^[A-Za-z0-9+/]{43}=$/.test(text ?? "");

function checkWireguard(text: string): VpnFileCheck {
    const sections: Array<{ name: string, values: Map<string, string> }> = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, "").trim();
        if (!line) continue;
        const header = line.match(/^\[(.+)\]$/);
        if (header) {
            sections.push({ name: header[1].trim().toLowerCase(), values: new Map() });
            continue;
        }
        const at = line.indexOf("=");
        if (at < 0 || sections.length === 0) return fail("Not a valid WireGuard file");
        const key = line.slice(0, at).trim().toLowerCase();
        if (WG_COMMANDS.includes(key)) return fail(`Refused: the file runs commands (${line.slice(0, at).trim()})`);
        sections[sections.length - 1].values.set(key, line.slice(at + 1).trim());
    }
    const interfaces = sections.filter(section => section.name === "interface");
    const peers = sections.filter(section => section.name === "peer");
    if (interfaces.length !== 1) return fail("The [Interface] section is missing or there are several");
    if (!isKey(interfaces[0].values.get("privatekey"))) return fail("The private key is missing or invalid");
    if (!interfaces[0].values.get("address")) return fail("The address is missing");
    if (peers.length === 0) return fail("The [Peer] section is missing");
    for (const { values } of peers) {
        if (!isKey(values.get("publickey"))) return fail("The server's public key is missing or invalid");
        if (!values.get("allowedips")) return fail("AllowedIPs is missing");
    }
    const server = peers.map(peer => peer.values.get("endpoint")).find(endpoint => endpoint);
    if (!server) return fail("The server's address (Endpoint) is missing");
    return { ok: true, kind: "wireguard", server };
}

function checkOpenvpn(text: string): VpnFileCheck {
    const directives = new Map<string, string>();
    let block: string | null = null;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        // <ca> ... </ca>: certificates and keys inside the file
        if (block) {
            if (line === `</${block}>`) block = null;
            continue;
        }
        if (!line || line.startsWith("#") || line.startsWith(";")) continue;
        const open = line.match(/^<([\w-]+)>$/);
        if (open) {
            // a <connection> block holds ordinary directives
            if (open[1] === "connection") continue;
            block = open[1];
            directives.set(block, "");
            continue;
        }
        if (line === "</connection>") continue;
        // the config parser strips quotes and backslashes, and "--up" works like "up"
        const [first, ...rest] = line.split(/\s+/);
        const name = first.replace(/["'\\]/g, "").replace(/^--/, "").toLowerCase();
        if (OVPN_COMMANDS.includes(name)) return fail(`Refused: the file runs commands or loads code (${name})`);
        if (!directives.has(name)) directives.set(name, rest.join(" "));
    }
    if (block) return fail(`The <${block}> block isn't closed`);
    if (!directives.has("client") && !directives.has("tls-client")) return fail("Not an OpenVPN client file");
    const server = directives.get("remote")?.split(" ")[0];
    if (!server) return fail("The server's address (remote) is missing");
    if (!["ca", "pkcs12", "peer-fingerprint"].some(name => directives.has(name))) return fail("The server's certificate (ca) is missing");
    return { ok: true, kind: "openvpn", server };
}

export function checkVpnFile(name: string, text: string): VpnFileCheck {
    if (!text.trim()) return fail("The file is empty");
    if (/\.ovpn$/i.test(name)) return checkOpenvpn(text);
    if (/\.conf$/i.test(name)) {
        // OpenVPN files are sometimes called .conf as well
        return /^\s*\[interface\]/im.test(text) ? checkWireguard(text) : checkOpenvpn(text);
    }
    return fail("Only .conf (WireGuard) and .ovpn (OpenVPN) files");
}

// an interface name for the kernel: at most 15 characters, not taken yet
export function interfaceName(fileName: string, taken: string[]): string {
    const base = fileName.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 15) || "vpn";
    let name = base;
    for (let i = 2; taken.includes(name); i++) name = base.slice(0, 15 - `-${i}`.length) + `-${i}`;
    return name;
}
