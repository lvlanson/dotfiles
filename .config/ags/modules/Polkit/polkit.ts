// Polkit authentication agent: the password prompt for pkexec, systemctl,
// mounting disks, ... in the style of the bar. It replaces hyprpolkitagent
// (only one agent can be registered per session).
//
// polkitd talks to the agent over D-Bus (org.freedesktop.PolicyKit1.AuthenticationAgent,
// exported here directly: gjs can't implement the async PolkitAgent.Listener vfunc),
// PolkitAgent.Session runs the setuid helper that checks the password.
//
// The prompt is a full-screen overlay on the focused monitor with exclusive
// keyboard focus, so it is always focused the moment it appears.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import Polkit from "gi://Polkit?version=1.0";
import PolkitAgent from "gi://PolkitAgent?version=1.0";

const OBJECT_PATH = "/org/ags/PolicyKit1/AuthenticationAgent";

// one authentication request from polkit
interface Request {
    message: string
    actionId: string
    identities: Polkit.Identity[]
    cookie: string
    invocation: Gio.DBusMethodInvocation
}

// the identity to authenticate as: the current user if allowed, else the first (e.g. root)
function pickIdentity(identities: Polkit.Identity[]): Polkit.Identity {
    const me = GLib.get_user_name();
    return identities.find(identity =>
        identity instanceof Polkit.UnixUser && identity.get_name() === me) ?? identities[0];
}

function identityName(identity: Polkit.Identity): string {
    if (identity instanceof Polkit.UnixUser) {
        return identity.get_name() ?? `uid ${identity.get_uid()}`;
    }
    return identity.to_string();
}

// the monitor with keyboard focus, so the prompt appears where you are looking
function focusedMonitor(): Gdk.Monitor | null {
    const name = AstalHyprland.get_default().get_focused_monitor()?.get_name();
    return app.monitors.find(monitor => monitor.get_connector() === name) ?? app.monitors[0] ?? null;
}

class AuthDialog {
    private window: Astal.Window
    private entry: Gtk.PasswordEntry
    private promptLabel: Gtk.Label
    private errorLabel: Gtk.Label
    private card: Gtk.Box
    private authButton: Gtk.Button
    private session: PolkitAgent.Session | null = null
    private identity: Polkit.Identity
    private finished: boolean = false

    constructor(private request: Request, private onDone: () => void) {
        this.identity = pickIdentity(request.identities);

        this.card = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 14,
            cssClasses: ["auth-card"],
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
        });

        const header = new Gtk.Box({ spacing: 12 });
        header.append(new Gtk.Label({ label: "󰌾", cssClasses: ["auth-icon"] }));
        header.append(new Gtk.Label({ label: "Authentication required", cssClasses: ["auth-title"], xalign: 0 }));
        this.card.append(header);

        this.card.append(new Gtk.Label({
            label: request.message,
            wrap: true,
            wrapMode: Pango.WrapMode.WORD_CHAR,
            maxWidthChars: 40,
            xalign: 0,
            cssClasses: ["auth-message"],
        }));
        this.card.append(new Gtk.Label({
            label: request.actionId,
            ellipsize: Pango.EllipsizeMode.MIDDLE,
            xalign: 0,
            tooltipText: request.actionId,
            cssClasses: ["auth-action"],
        }));

        this.promptLabel = new Gtk.Label({ xalign: 0, cssClasses: ["auth-prompt"] });
        this.card.append(this.promptLabel);
        this.entry = new Gtk.PasswordEntry({ showPeekIcon: true, hexpand: true, cssClasses: ["auth-entry"] });
        this.entry.connect("activate", () => this.submit());
        this.card.append(this.entry);
        this.errorLabel = new Gtk.Label({ xalign: 0, wrap: true, visible: false, cssClasses: ["auth-error"] });
        this.card.append(this.errorLabel);

        const buttons = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END });
        const cancelButton = new Gtk.Button({ label: "Cancel", cssClasses: ["auth-button"] });
        cancelButton.connect("clicked", () => this.cancel());
        this.authButton = new Gtk.Button({ label: "Authenticate", cssClasses: ["auth-button", "auth-button-primary"] });
        this.authButton.connect("clicked", () => this.submit());
        buttons.append(cancelButton);
        buttons.append(this.authButton);
        this.card.append(buttons);

        // full-screen backdrop, the card sits in its center
        const backdrop = new Gtk.Box({ cssClasses: ["auth-backdrop"], hexpand: true, vexpand: true });
        backdrop.append(this.card);
        this.card.set_hexpand(true);

        const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor;
        this.window = new Astal.Window({
            name: "polkit",
            namespace: "polkit",
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.IGNORE,
            keymode: Astal.Keymode.EXCLUSIVE,
            anchor: TOP | BOTTOM | LEFT | RIGHT,
            gdkmonitor: focusedMonitor(),
            application: app,
        });
        this.window.set_child(backdrop);

        const keys = new Gtk.EventControllerKey();
        keys.connect("key-pressed", (_controller, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                this.cancel();
                return true;
            }
            return false;
        });
        this.window.add_controller(keys);

        this.window.present();
        this.focusEntry();
        this.startSession();
    }

    private focusEntry() {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this.entry.grab_focus();
            return GLib.SOURCE_REMOVE;
        });
    }

    // a session asks for one password; after a wrong one a new session starts
    private startSession() {
        this.session = PolkitAgent.Session.new(this.identity, this.request.cookie);
        this.session.connect("request", (_session, prompt: string, echoOn: boolean) => {
            const text = prompt.trim().replace(/:$/, "");
            this.promptLabel.set_label(`${text} for ${identityName(this.identity)}`);
            this.entry.set_text("");
            this.entry.set_show_peek_icon(!echoOn);
            this.setBusy(false);
            this.focusEntry();
        });
        this.session.connect("show-error", (_session, text: string) => this.showError(text));
        this.session.connect("show-info", (_session, text: string) => this.showError(text));
        this.session.connect("completed", (_session, gained: boolean) => {
            if (gained) {
                this.finish(true);
            } else if (!this.finished) {
                this.showError("Wrong password, try again");
                this.card.add_css_class("auth-shake");
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
                    this.card.remove_css_class("auth-shake");
                    return GLib.SOURCE_REMOVE;
                });
                this.startSession();
            }
        });
        this.setBusy(true);
        this.session.initiate();
    }

    private submit() {
        if (!this.session || !this.entry.get_sensitive()) {
            return;
        }
        this.errorLabel.set_visible(false);
        this.setBusy(true);
        this.session.response(this.entry.get_text());
    }

    private setBusy(busy: boolean) {
        this.entry.set_sensitive(!busy);
        this.authButton.set_sensitive(!busy);
    }

    private showError(text: string) {
        this.errorLabel.set_label(text);
        this.errorLabel.set_visible(true);
    }

    public cancel(reason = "Authentication dialog was dismissed") {
        this.finish(false, reason);
    }

    public get cookie(): string {
        return this.request.cookie;
    }

    private finish(gained: boolean, reason = "") {
        if (this.finished) {
            return;
        }
        this.finished = true;
        this.session?.cancel();
        this.session = null;
        this.window.close();
        this.window.destroy();

        // on success the helper already told polkitd, the reply just ends the request
        if (gained) {
            this.request.invocation.return_value(null);
        } else {
            this.request.invocation.return_dbus_error("org.freedesktop.PolicyKit1.Error.Cancelled", reason);
        }
        this.onDone();
    }
}

const AGENT_XML = `
<node>
  <interface name="org.freedesktop.PolicyKit1.AuthenticationAgent">
    <method name="BeginAuthentication">
      <arg type="s" name="action_id" direction="in"/>
      <arg type="s" name="message" direction="in"/>
      <arg type="s" name="icon_name" direction="in"/>
      <arg type="a{ss}" name="details" direction="in"/>
      <arg type="s" name="cookie" direction="in"/>
      <arg type="a(sa{sv})" name="identities" direction="in"/>
    </method>
    <method name="CancelAuthentication">
      <arg type="s" name="cookie" direction="in"/>
    </method>
  </interface>
</node>`;

// identities arrive as (kind, details), e.g. ("unix-user", {"uid": 1000})
function toIdentity([kind, details]: [string, Record<string, GLib.Variant>]): Polkit.Identity | null {
    if (kind === "unix-user" && details.uid) {
        return Polkit.UnixUser.new(details.uid.deepUnpack() as number);
    }
    if (kind === "unix-group" && details.gid) {
        return Polkit.UnixGroup.new(details.gid.deepUnpack() as number);
    }
    return null;
}

// receives the requests from polkitd and shows them one after another
class AuthAgent {
    private queue: Request[] = []
    private active: AuthDialog | null = null

    BeginAuthenticationAsync(params: GLib.Variant[], invocation: Gio.DBusMethodInvocation) {
        const [actionId, message, _iconName, _details, cookie, rawIdentities] =
            (params as unknown as [string, string, string, Record<string, string>, string, Array<[string, Record<string, GLib.Variant>]>]);
        const identities = rawIdentities.map(toIdentity).filter((identity): identity is Polkit.Identity => identity !== null);
        if (identities.length === 0) {
            invocation.return_dbus_error("org.freedesktop.PolicyKit1.Error.Failed", "No identity to authenticate as");
            return;
        }
        this.queue.push({ actionId, message, cookie, identities, invocation });
        this.next();
    }

    CancelAuthenticationAsync(params: GLib.Variant[], invocation: Gio.DBusMethodInvocation) {
        const [cookie] = params as unknown as [string];
        invocation.return_value(null);
        const queued = this.queue.find(request => request.cookie === cookie);
        if (queued) {
            this.queue = this.queue.filter(request => request !== queued);
            queued.invocation.return_dbus_error("org.freedesktop.PolicyKit1.Error.Cancelled", "Cancelled");
        }
        if (this.active?.cookie === cookie) {
            this.active.cancel("Cancelled by the requesting program");
        }
    }

    private next() {
        if (this.active) {
            return;
        }
        const request = this.queue.shift();
        if (!request) {
            return;
        }
        this.active = new AuthDialog(request, () => {
            this.active = null;
            this.next();
        });
    }
}

let exported: Gio.DBusExportedObject | null = null;

// registers ags as the polkit agent of this session, call once from app.tsx
export function startPolkitAgent() {
    try {
        const pid = new Gio.Credentials().get_unix_pid();
        const subject = Polkit.UnixSession.new_for_process_sync(pid, null);
        if (!subject) {
            throw new Error("no logind session for this process");
        }
        // polkitd calls back on the connection that registered, the authority uses the shared system bus
        const bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, null);
        exported = Gio.DBusExportedObject.wrapJSObject(AGENT_XML, new AuthAgent());
        exported.export(bus, OBJECT_PATH);
        Polkit.Authority.get_sync(null).register_authentication_agent_sync(
            subject, GLib.get_language_names()[0] ?? "en_US.UTF-8", OBJECT_PATH, null);
        print("polkit agent registered");
    } catch (err) {
        // usually another agent (hyprpolkitagent) is still running
        printerr("polkit agent registration failed:", err);
        exported?.unexport();
        exported = null;
    }
}
