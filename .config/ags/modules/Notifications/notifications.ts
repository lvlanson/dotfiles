// Notifications: ags is the notification daemon (org.freedesktop.Notifications,
// replaces swaync). New notifications pop up as cards in the style of the
// polkit prompt in the top right corner of the bar's monitor; the bell island
// in the bar opens a panel in the style of the quick settings with every
// notification that is still open, a Do Not Disturb switch and "Clear all".
// Several notifications of one app share a tile there: a click unfolds them,
// its close button closes them all.
//
// A popup that times out only leaves the screen, the notification stays in the
// panel until it is closed there (or by the app), or until it is as old as the
// settings say. Both times are the settings', whatever an app asks for (Settings >
// Notifications, 0 is never). Transient notifications are not kept. Critical ones stay on screen until closed and also show while
// Do Not Disturb is on.
//
// While a game is streamed (Steam Remote Play) nothing pops up at all, not even
// critical ones: a popup takes the focus away from the game. The panel lists them.
import { Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { interval, timeout, Timer } from "ags/time";
import Astal from "gi://Astal?version=4.0";
import AstalHyprland from "gi://AstalHyprland";
import Notifd from "gi://AstalNotifd?version=0.1";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";
import Island from "../island";
import IconLabel, { iconButton } from "../iconLabel";
import { getMainMonitor } from "../mainMonitor";
import { getSettings, onSettingsChanged } from "../Settings/store";
import { onQuietChanged, quietForAnHour, quietUntil } from "./quiet";

// how often the panel is looked through for old notifications
const CLEANUP_INTERVAL = 60_000;
// never more popups on screen than this, the oldest make room
const MAX_POPUPS = 5;
const REVEAL_TIME = 200;

const ICON_BELL = "󰂚";
const ICON_BELL_DND = "󰂛";
const ICON_FOLD = "󰅀";
const ICON_UNFOLD = "󰅂";

let notifd: Notifd.Notifd;

// this virtual monitor exists exactly as long as a game is streamed, see
// hypr/scripts/stream-display.sh
const STREAM_MONITOR = "STREAM";

function isStreaming(): boolean {
    return AstalHyprland.get_default().get_monitors().some(monitor => monitor.get_name() === STREAM_MONITOR);
}

function iconTheme(): Gtk.IconTheme {
    return Gtk.IconTheme.get_for_display(Gdk.Display.get_default()!);
}

function filePath(path: string): string | null {
    if (!path) return null;
    const file = path.startsWith("file://") ? GLib.filename_from_uri(path)[0] : path;
    return file && GLib.file_test(file, GLib.FileTest.EXISTS) ? file : null;
}

const THUMB_SIZE = 48;
const PREVIEW_MAX_HEIGHT = 180;

// A Gtk.Picture asks for the full size of its image: a screenshot made the
// card as big as the screen. These two ask for a fixed size instead.

// a small square next to the text (avatars, app pictures), cropped to fill it
class Thumbnail extends Gtk.Picture {
    vfunc_measure(_orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
        return [THUMB_SIZE, THUMB_SIZE, -1, -1];
    }
}

GObject.registerClass({ GTypeName: "NotificationThumbnail" }, Thumbnail);

// a preview under the text (screenshots, photos): as wide as the card, as high
// as the image's proportions give, but at most PREVIEW_MAX_HEIGHT (cropped then)
class Preview extends Gtk.Picture {
    vfunc_get_request_mode(): Gtk.SizeRequestMode {
        return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH;
    }

    vfunc_measure(orientation: Gtk.Orientation, forSize: number): [number, number, number, number] {
        if (orientation === Gtk.Orientation.HORIZONTAL) return [0, 0, -1, -1];
        const paintable = this.get_paintable();
        const ratio = paintable && paintable.get_intrinsic_width() > 0
            ? paintable.get_intrinsic_height() / paintable.get_intrinsic_width()
            : 0.5;
        const height = forSize > 0 ? Math.min(PREVIEW_MAX_HEIGHT, Math.round(forSize * ratio)) : PREVIEW_MAX_HEIGHT;
        return [height, height, -1, -1];
    }
}

GObject.registerClass({ GTypeName: "NotificationPreview" }, Preview);

// big or clearly not square: a screenshot or a photo, shown under the text
function isPreview(width: number, height: number): boolean {
    if (width <= 0 || height <= 0) return false;
    const ratio = width / height;
    return Math.max(width, height) >= 400 || ratio > 1.3 || ratio < 0.77;
}

interface NotificationImage {
    widget: Gtk.Widget
    // "side": next to the text, "below": under it, across the card
    placement: "side" | "below"
}

// the picture of a notification: an image file or an icon name
function imageWidget(n: Notifd.Notification): NotificationImage | null {
    const image = n.get_image();
    const file = filePath(image);
    if (file) {
        let texture: Gdk.Texture | null = null;
        try {
            texture = Gdk.Texture.new_from_filename(file);
        } catch (err) {
            print("notifications: loading", file, "failed:", err);
            return null;
        }
        const below = isPreview(texture.get_width(), texture.get_height());
        const picture = below ? new Preview({ hexpand: true }) : new Thumbnail();
        picture.set_paintable(texture);
        picture.set_content_fit(Gtk.ContentFit.COVER);
        const frame = new Gtk.Box({
            cssClasses: ["nt-image", below ? "nt-image-preview" : "nt-image-thumb"],
            overflow: Gtk.Overflow.HIDDEN,
            valign: Gtk.Align.START,
            hexpand: below,
        });
        frame.append(picture);
        return { widget: frame, placement: below ? "below" : "side" };
    }
    // an icon name that is just the app icon is already in the header
    if (image && !appIconNames(n).includes(image) && iconTheme().has_icon(image)) {
        return {
            widget: new Gtk.Image({ iconName: image, pixelSize: 40, valign: Gtk.Align.START, cssClasses: ["nt-image-icon"] }),
            placement: "side",
        };
    }
    return null;
}

function appIconNames(n: Notifd.Notification): string[] {
    return [n.get_app_icon(), n.get_desktop_entry(), n.get_app_name()?.toLowerCase()]
        .filter((name): name is string => !!name);
}

// the small app icon in the header, a bell glyph if the app has none
function appIconWidget(n: Notifd.Notification): Gtk.Widget {
    for (const name of appIconNames(n)) {
        const file = filePath(name);
        if (file) {
            return new Gtk.Image({ file, pixelSize: 16, cssClasses: ["nt-app-icon"] });
        }
        if (iconTheme().has_icon(name)) {
            return new Gtk.Image({ iconName: name, pixelSize: 16, cssClasses: ["nt-app-icon"] });
        }
    }
    return new Gtk.Label({ label: ICON_BELL, cssClasses: ["nt-app-icon", "nt-app-glyph"] });
}

// bodies may contain the markup the spec allows; anything that doesn't parse is shown as text
function setBody(label: Gtk.Label, text: string) {
    try {
        Pango.parse_markup(text, -1, "\0");
        label.set_markup(text);
    } catch {
        label.set_label(text);
    }
}

function timeText(unix: number): string {
    const then = GLib.DateTime.new_from_unix_local(unix);
    const minutes = Math.floor((GLib.get_real_time() / 1e6 - unix) / 60);
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes} min`;
    const today = GLib.DateTime.new_now_local().format("%F");
    return then.format(then.format("%F") === today ? "%H:%M" : "%d.%m. %H:%M") ?? "";
}

function appLabel(n: Notifd.Notification): Gtk.Label {
    return new Gtk.Label({
        label: n.get_app_name() || "Notification",
        cssClasses: ["nt-app"],
        xalign: 0,
        hexpand: true,
        ellipsize: Pango.EllipsizeMode.END,
    });
}

function defaultAction(n: Notifd.Notification): Notifd.Action | undefined {
    return n.get_actions().find(action => action.get_id() === "default");
}

// one notification: header (app, time, close), picture, summary, body and action pills.
// "popup" cards float on their own, "panel" cards sit on the panel like tiles,
// "grouped" ones too, but below the tile of their app: they don't name it again
function buildCard(n: Notifd.Notification, kind: "popup" | "panel" | "grouped", onClick: () => void): Gtk.Box {
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        cssClasses: ["nt-card", kind === "popup" ? "nt-popup" : "nt-item"],
    });
    if (n.get_urgency() === Notifd.Urgency.CRITICAL) {
        card.add_css_class("nt-critical");
    }

    const header = new Gtk.Box({ spacing: 8 });
    if (kind !== "grouped") {
        header.append(appIconWidget(n));
        header.append(appLabel(n));
    }
    header.append(new Gtk.Label({
        label: timeText(n.get_time()),
        cssClasses: ["nt-time"],
        xalign: 0,
        hexpand: kind === "grouped",
    }));
    const close = iconButton("󰅖", { cssClasses: ["nt-close"], tooltipText: "Close" });
    close.connect("clicked", () => n.dismiss());
    header.append(close);
    card.append(header);

    const content = new Gtk.Box({ spacing: 12 });
    const image = imageWidget(n);
    if (image?.placement === "side") content.append(image.widget);
    const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3, hexpand: true });
    text.append(new Gtk.Label({
        label: n.get_summary(),
        cssClasses: ["nt-summary"],
        xalign: 0,
        wrap: true,
        wrapMode: Pango.WrapMode.WORD_CHAR,
        maxWidthChars: 36,
        lines: 2,
        ellipsize: Pango.EllipsizeMode.END,
    }));
    if (n.get_body()) {
        const body = new Gtk.Label({
            cssClasses: ["nt-body"],
            xalign: 0,
            wrap: true,
            wrapMode: Pango.WrapMode.WORD_CHAR,
            maxWidthChars: 36,
            lines: kind === "popup" ? 4 : 6,
            ellipsize: Pango.EllipsizeMode.END,
        });
        setBody(body, n.get_body());
        text.append(body);
    }
    content.append(text);
    card.append(content);
    if (image?.placement === "below") card.append(image.widget);

    const actions = n.get_actions().filter(action => action.get_id() !== "default");
    if (actions.length > 0) {
        const row = new Gtk.Box({ spacing: 6, homogeneous: true });
        for (const action of actions) {
            const button = new Gtk.Button({ label: action.get_label(), cssClasses: ["qs-pill", "nt-action"], hexpand: true });
            button.connect("clicked", () => {
                n.invoke(action.get_id());
                if (!n.get_resident()) n.dismiss();
            });
            row.append(button);
        }
        card.append(row);
    }

    // a click on the card itself runs the default action (usually: open the app)
    const click = new Gtk.GestureClick();
    click.connect("released", () => {
        const action = defaultAction(n);
        if (action) {
            n.invoke(action.get_id());
            if (!n.get_resident()) n.dismiss();
        }
        onClick();
    });
    card.add_controller(click);
    if (defaultAction(n)) card.add_css_class("nt-clickable");
    return card;
}

// what belongs together in the panel: everything one app sent
function groupKey(n: Notifd.Notification): string {
    return (n.get_app_name() || n.get_desktop_entry() || "").toLowerCase();
}

interface GroupOptions {
    open: boolean
    onToggle: (open: boolean) => void
    onCloseAll: () => void
    onCardClick: (n: Notifd.Notification) => void
}

// several notifications of one app (newest first): a tile with their number and
// the newest (or a critical) summary, a click on it unfolds the cards below
function buildGroup(notifications: Notifd.Notification[], options: GroupOptions): Gtk.Box {
    const newest = notifications[0];
    let open = options.open;

    const tile = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        cssClasses: ["nt-card", "nt-item", "nt-clickable"],
    });
    // a critical one is not hidden behind newer ones
    const critical = notifications.find(n => n.get_urgency() === Notifd.Urgency.CRITICAL);
    if (critical) tile.add_css_class("nt-critical");

    const header = new Gtk.Box({ spacing: 8 });
    header.append(appIconWidget(newest));
    header.append(appLabel(newest));
    header.append(new Gtk.Label({ label: `${notifications.length}`, cssClasses: ["nt-count"], valign: Gtk.Align.CENTER }));
    header.append(new Gtk.Label({ label: timeText(newest.get_time()), cssClasses: ["nt-time"] }));
    const arrow = iconButton("", { cssClasses: ["nt-close"] });
    header.append(arrow);
    const close = iconButton("󰅖", { cssClasses: ["nt-close"], tooltipText: `Close all ${notifications.length}` });
    close.connect("clicked", options.onCloseAll);
    header.append(close);
    tile.append(header);

    const preview = new Gtk.Label({
        label: (critical ?? newest).get_summary(),
        cssClasses: ["nt-summary"],
        xalign: 0,
        maxWidthChars: 36,
        singleLineMode: true,
        ellipsize: Pango.EllipsizeMode.END,
    });
    tile.append(preview);

    const cards = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, cssClasses: ["nt-group-cards"] });
    const revealer = new Gtk.Revealer({
        transitionType: Gtk.RevealerTransitionType.SLIDE_DOWN,
        transitionDuration: REVEAL_TIME,
        child: cards,
    });

    const show = () => {
        // the cards (and their pictures) are only made once they are looked at
        if (open && !cards.get_first_child()) {
            for (const n of notifications) {
                cards.append(buildCard(n, "grouped", () => options.onCardClick(n)));
            }
        }
        arrow.icon.set_label(open ? ICON_FOLD : ICON_UNFOLD);
        arrow.set_tooltip_text(open ? "Fold" : "Unfold");
        preview.set_visible(!open);
        revealer.set_reveal_child(open);
    };
    const toggle = () => {
        open = !open;
        options.onToggle(open);
        show();
    };
    arrow.connect("clicked", toggle);
    const click = new Gtk.GestureClick();
    click.connect("released", toggle);
    tile.add_controller(click);
    show();

    const group = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    group.append(tile);
    group.append(revealer);
    return group;
}

interface Popup {
    revealer: Gtk.Revealer
    timer?: Timer
    hovered: boolean
}

// the stack of popups, newest on top
class Popups {
    private window: Astal.Window | null = null
    private list: Gtk.Box | null = null
    private popups = new Map<number, Popup>()

    constructor() {
        notifd.connect("notified", (_notifd, id: number, replaced: boolean) => {
            const n = notifd.get_notification(id);
            if (!n) return;
            const critical = n.get_urgency() === Notifd.Urgency.CRITICAL;
            if (isStreaming() || (notifd.get_dont_disturb() && !critical)) {
                // nothing pops up, the panel still lists it; transient ones are dropped
                if (n.get_transient()) n.expire();
                return;
            }
            if (replaced && this.popups.has(id)) {
                this.replace(id, n);
            } else {
                this.add(id, n);
            }
        });
        notifd.connect("resolved", (_notifd, id: number) => this.remove(id));
        // a stream starts: popups already on screen leave it
        AstalHyprland.get_default().connect("monitor-added", () => {
            if (!isStreaming()) return;
            for (const id of [...this.popups.keys()]) this.hide(id);
        });
    }

    private ensureWindow() {
        if (this.window) return;
        const focused = AstalHyprland.get_default().get_focused_monitor()?.get_name();
        // popups appear on the main monitor (the bar's), else on the focused one
        const monitor = getMainMonitor()
            ?? app.monitors.find(m => m.get_connector() === focused)
            ?? app.monitors[0];
        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["nt-popups"] });
        const { TOP, RIGHT } = Astal.WindowAnchor;
        this.window = new Astal.Window({
            name: "notifications",
            namespace: "notifications",
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.NORMAL,
            keymode: Astal.Keymode.NONE,
            anchor: TOP | RIGHT,
            gdkmonitor: monitor,
            application: app,
        });
        this.window.set_child(this.list);
        this.window.present();
    }

    // the window only exists while something is on screen, so it always opens on a monitor that is there
    private closeWindowIfEmpty() {
        if (this.popups.size > 0 || !this.window) return;
        this.window.destroy();
        this.window = null;
        this.list = null;
    }

    private add(id: number, n: Notifd.Notification) {
        this.ensureWindow();
        const revealer = new Gtk.Revealer({
            transitionType: Gtk.RevealerTransitionType.SLIDE_DOWN,
            transitionDuration: REVEAL_TIME,
        });
        const popup: Popup = { revealer, hovered: false };
        this.popups.set(id, popup);
        this.fill(id, n, popup);
        this.list!.prepend(revealer);
        revealer.set_reveal_child(true);

        // pause while the pointer is on it
        const motion = new Gtk.EventControllerMotion();
        motion.connect("enter", () => {
            popup.hovered = true;
            popup.timer?.cancel();
        });
        motion.connect("leave", () => {
            popup.hovered = false;
            const current = notifd.get_notification(id);
            if (current) this.startTimer(id, current, popup);
        });
        revealer.add_controller(motion);

        // too many: the oldest make room (they stay in the panel)
        const ids = [...this.popups.keys()];
        for (const old of ids.slice(0, Math.max(0, ids.length - MAX_POPUPS))) {
            this.hide(old);
        }
    }

    private replace(id: number, n: Notifd.Notification) {
        const popup = this.popups.get(id)!;
        this.fill(id, n, popup);
    }

    private fill(id: number, n: Notifd.Notification, popup: Popup) {
        popup.revealer.set_child(buildCard(n, "popup", () => this.hide(id)));
        this.startTimer(id, n, popup);
    }

    private startTimer(id: number, n: Notifd.Notification, popup: Popup) {
        popup.timer?.cancel();
        popup.timer = undefined;
        if (popup.hovered || n.get_urgency() === Notifd.Urgency.CRITICAL) return;
        const seconds = getSettings().popupTime;
        if (seconds === 0) return;
        popup.timer = timeout(seconds * 1000, () => {
            popup.timer = undefined;
            // transient notifications are not kept in the panel
            if (n.get_transient()) {
                n.expire();
            } else {
                this.hide(id);
            }
        });
    }

    // takes the popup off screen, the notification itself stays open
    private hide(id: number) {
        const popup = this.popups.get(id);
        if (!popup) return;
        this.popups.delete(id);
        popup.timer?.cancel();
        popup.revealer.set_reveal_child(false);
        timeout(REVEAL_TIME, () => {
            this.list?.remove(popup.revealer);
            this.closeWindowIfEmpty();
        });
    }

    private remove(id: number) {
        this.hide(id);
    }
}

// as long as the animation in island.scss
const FLARE_TIME = 1400;

// bell island and notification panel
export default class Notifications extends Island {
    private list: Gtk.Box
    private empty: Gtk.Box
    private dndButton: Gtk.Button & { icon: IconLabel }
    private clearButton: Gtk.Button
    // the apps whose notifications are unfolded, the panel is rebuilt a lot
    private openGroups = new Set<string>()
    private closing = false
    private flareTimer: Timer | undefined

    constructor() {
        super(ICON_BELL);
        this.popover!.set_halign(Gtk.Align.END);
        this.popoverBox!.add_css_class("qs-panel");
        this.popoverBox!.add_css_class("nt-panel");

        const header = new Gtk.Box({ spacing: 8 });
        header.append(new Gtk.Label({ label: "Notifications", cssClasses: ["qs-title"], hexpand: true, xalign: 0 }));
        this.clearButton = new Gtk.Button({ label: "Clear all", cssClasses: ["qs-pill", "qs-head-pill"], valign: Gtk.Align.CENTER });
        this.clearButton.connect("clicked", () => this.closeAll(notifd.get_notifications()));
        this.dndButton = iconButton("", { cssClasses: ["qs-power"] });
        this.dndButton.connect("clicked", () => notifd.set_dont_disturb(!notifd.get_dont_disturb()));
        // on the bell in the bar too
        for (const widget of [this, this.dndButton]) {
            const hour = new Gtk.GestureClick({ button: 3 });
            hour.connect("pressed", gesture => {
                gesture.set_state(Gtk.EventSequenceState.CLAIMED);
                quietForAnHour();
            });
            widget.add_controller(hour);
        }
        onQuietChanged(() => this.sync());
        header.append(this.clearButton);
        header.append(this.dndButton);
        this.popoverBox!.append(header);

        this.list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        const scroll = new Gtk.ScrolledWindow({
            hscrollbarPolicy: Gtk.PolicyType.NEVER,
            propagateNaturalHeight: true,
            maxContentHeight: 560,
        });
        scroll.set_child(this.list);
        this.popoverBox!.append(scroll);

        this.empty = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["nt-empty"] });
        this.empty.append(new Gtk.Label({ label: ICON_BELL, cssClasses: ["nt-empty-icon"] }));
        this.empty.append(new Gtk.Label({ label: "No notifications", cssClasses: ["qs-value"] }));
        this.popoverBox!.append(this.empty);

        notifd.connect("notified", () => {
            this.sync();
            this.flare();
        });
        notifd.connect("resolved", () => this.sync());
        notifd.connect("notify::dont-disturb", () => this.sync());
        AstalHyprland.get_default().connect("notify::monitors", () => this.sync());
        // the times ("5 min") are refreshed whenever the panel opens
        this.popover!.connect("show", () => this.sync());
        this.sync();
    }

    // the island lights up once when something arrives
    private flare() {
        if (notifd.get_dont_disturb() || isStreaming()) return;
        this.flareTimer?.cancel();
        // off and on again, or a second one right after the first wouldn't restart it
        this.remove_css_class("island-flare");
        this.flareTimer = timeout(16, () => {
            this.add_css_class("island-flare");
            this.flareTimer = timeout(FLARE_TIME, () => this.remove_css_class("island-flare"));
        });
    }

    // closes many at once, the panel is rebuilt once and not for each of them
    private closeAll(notifications: Notifd.Notification[]) {
        this.closing = true;
        try {
            for (const n of notifications) n.dismiss();
        } finally {
            this.closing = false;
        }
        this.sync();
    }

    private sync() {
        if (this.closing) return;
        const dnd = notifd.get_dont_disturb();
        const notifications = notifd.get_notifications().sort((a, b) => b.get_time() - a.get_time() || b.get_id() - a.get_id());
        const count = notifications.length;

        const streaming = isStreaming();
        const until = quietUntil();
        const dndText = until ? `Do Not Disturb until ${until}` : "Do Not Disturb is on";
        this.islandLabel.set_label(`${dnd || streaming ? ICON_BELL_DND : ICON_BELL}${count > 0 ? `  ${count}` : ""}`);
        this.islandLabel.set_tooltip_text(streaming ? "Muted while a game is streamed" : dnd ? dndText : `${count} notification${count === 1 ? "" : "s"}`);
        this.dndButton.icon.set_label(dnd ? ICON_BELL_DND : ICON_BELL);
        this.dndButton.set_tooltip_text(dnd ? dndText : "Do Not Disturb: off\nRight click: for an hour");
        if (dnd) {
            this.dndButton.add_css_class("nt-dnd-on");
        } else {
            this.dndButton.remove_css_class("nt-dnd-on");
        }

        // rebuilt only while it can be seen, and every time it opens
        if (this.popover!.get_visible() || count === 0) {
            let child = this.list.get_first_child();
            while (child) {
                const next = child.get_next_sibling();
                this.list.remove(child);
                child = next;
            }
            const onCardClick = (n: Notifd.Notification) => {
                if (defaultAction(n)) this.popover!.popdown();
            };
            // sorted by time already, so the app with the newest one comes first
            const groups = new Map<string, Notifd.Notification[]>();
            for (const n of notifications) {
                const key = groupKey(n);
                groups.set(key, [...(groups.get(key) ?? []), n]);
            }
            // an app that is down to one notification starts folded again
            for (const key of this.openGroups) {
                if ((groups.get(key)?.length ?? 0) < 2) this.openGroups.delete(key);
            }
            for (const [key, members] of groups) {
                if (members.length === 1) {
                    this.list.append(buildCard(members[0], "panel", () => onCardClick(members[0])));
                    continue;
                }
                this.list.append(buildGroup(members, {
                    open: this.openGroups.has(key),
                    onToggle: open => open ? this.openGroups.add(key) : this.openGroups.delete(key),
                    onCloseAll: () => this.closeAll(members),
                    onCardClick,
                }));
            }
        }
        this.list.set_visible(count > 0);
        this.empty.set_visible(count === 0);
        this.clearButton.set_visible(count > 0);
    }
}

GObject.registerClass({ GTypeName: "Notifications" }, Notifications);

let popups: Popups | null = null;

// closes what is older than the settings allow. Critical ones wait for the user
function closeOld() {
    const seconds = getSettings().notificationTime;
    if (seconds === 0) return;
    const limit = Date.now() / 1000 - seconds;
    for (const n of notifd.get_notifications()) {
        if (n.get_time() < limit && n.get_urgency() !== Notifd.Urgency.CRITICAL) n.expire();
    }
}

// takes the org.freedesktop.Notifications name and shows the popups, call once from app.tsx
// before anything else uses AstalNotifd
export function startNotifications() {
    notifd = Notifd.get_default();
    // ags decides when popups leave the screen; open notifications never expire on their own
    notifd.set_ignore_timeout(true);
    popups = new Popups();
    interval(CLEANUP_INTERVAL, closeOld);
    onSettingsChanged((_, changed) => {
        if (changed.includes("notificationTime")) closeOld();
    });
}
