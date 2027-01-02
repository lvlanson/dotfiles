// Clipboard history (SUPER + SHIFT + V, `ags request clipboard`): what cliphist
// collected, newest first, pictures with a preview. Type to filter, pick with
// the arrow keys; Enter or a click copies the entry again, the bin removes it.
// Pinned texts stay on top, also after clearing. They are kept in
// ~/.local/state/ags/clipboard-pins.json, readable only for you.
import { Gdk, Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import { iconButton } from "../iconLabel";
import { clearBox, Modal, showModal, toggleClass } from "../ui";

// rows made at once; filtering looks through all entries
const SHOWN = 40;

Gio._promisify(Gio.Subprocess.prototype, "communicate_async", "communicate_finish");

// pin: kept by us, the whole text; the others are lines of cliphist, cut off after 100 characters
interface Entry { line: string, id: string, text: string, image: string | null, pin?: boolean }

const PINS_FILE = `${GLib.get_user_state_dir()}/ags/clipboard-pins.json`;

function readPins(): string[] {
    try {
        const pins = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(PINS_FILE)[1]));
        return Array.isArray(pins) ? pins.filter(pin => typeof pin === "string") : [];
    } catch {
        return [];
    }
}

function writePins(pins: string[]) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(PINS_FILE), 0o755);
    GLib.file_set_contents_full(PINS_FILE, new TextEncoder().encode(JSON.stringify(pins, null, 2) + "\n"), GLib.FileSetContentsFlags.CONSISTENT, 0o600);
}

// runs a program with this text as its input
function feed(argv: string[], text: string) {
    const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDIN_PIPE);
    proc.communicate_utf8_async(text, null, null);
}

let open: Modal | null = null;

function parse(line: string): Entry {
    const tab = line.indexOf("\t");
    const text = line.slice(tab + 1);
    // "[[ binary data 212 KiB png 1280x720 ]]"
    const image = /^\[\[ binary data (.+?) (?:png|jpe?g|webp|bmp|gif) (\d+x\d+) \]\]$/.exec(text);
    return { line, id: line.slice(0, tab), text, image: image ? `${image[2].replace("x", " × ")}  ·  ${image[1]}` : null };
}

async function preview(entry: Entry, picture: Gtk.Picture) {
    try {
        const proc = Gio.Subprocess.new(["cliphist", "decode", entry.id], Gio.SubprocessFlags.STDOUT_PIPE);
        const [bytes] = await proc.communicate_async(null, null) as unknown as [GLib.Bytes];
        picture.set_paintable(Gdk.Texture.new_from_bytes(bytes));
    } catch (err) {
        print("clipboard: preview failed:", err);
    }
}

export async function toggleClipboard() {
    if (open) {
        open.close();
        return;
    }
    const card = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, cssClasses: ["auth-card", "clip-card"] });
    const header = new Gtk.Box({ spacing: 12 });
    header.append(new Gtk.Label({ label: "Clipboard", cssClasses: ["qs-title"], xalign: 0, hexpand: true }));
    const search = new Gtk.SearchEntry({ placeholderText: "Filter", widthChars: 24, cssClasses: ["kb-search"], valign: Gtk.Align.CENTER });
    // asks by changing its label, a second click clears
    const clear = new Gtk.Button({ label: "Clear", cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER, tooltipText: "Empty the history, pinned texts stay" });
    header.append(search);
    header.append(clear);
    card.append(header);
    const list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const scroll = new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER, minContentHeight: 440, maxContentHeight: 440, overlayScrolling: false, cssClasses: ["qs-scroll"],
    });
    scroll.set_child(list);
    card.append(scroll);

    let entries: Entry[] = [];
    let pins = readPins();
    // the marked row: Enter copies it, the arrow keys move it
    let marked = 0;
    let rows: Gtk.Button[] = [];
    const modal = showModal("clipboard", card, { onClose: () => { open = null; } });
    open = modal;

    const copy = (entry: Entry) => {
        modal.close();
        if (entry.pin) {
            feed(["wl-copy"], entry.text);
            return;
        }
        // the id is a number from cliphist itself
        execAsync(["bash", "-c", 'cliphist decode "$1" | wl-copy', "copy", entry.id]).catch(err => print("clipboard: copying failed:", err));
    };
    const matching = () => {
        const filter = search.get_text().trim().toLowerCase();
        const pinned: Entry[] = pins.map(text => ({ line: "", id: "", text, image: null, pin: true }));
        // a pinned text isn't listed a second time
        // (cliphist's list has one line of at most 100 characters of each)
        const short = (text: string) => text.trim().split(/\s+/).join(" ").slice(0, 90);
        const pinnedShort = new Set(pins.map(short));
        const rest = entries.filter(entry => entry.image !== null || !pinnedShort.has(short(entry.text)));
        return [...pinned, ...rest].filter(entry => filter === "" || entry.text.toLowerCase().includes(filter));
    };
    const mark = (index: number, scrollTo = true) => {
        marked = Math.max(0, Math.min(rows.length - 1, index));
        rows.forEach((row, i) => toggleClass(row, "clip-marked", i === marked));
        const row = rows[marked];
        if (!scrollTo || !row) return;
        const [ok, bounds] = row.compute_bounds(list);
        if (!ok) return;
        const view = scroll.get_vadjustment();
        view.clamp_page(bounds.get_y(), bounds.get_y() + bounds.get_height());
    };
    const fill = () => {
        clearBox(list);
        rows = [];
        const found = matching();
        if (found.length === 0) {
            list.append(new Gtk.Label({ label: entries.length === 0 ? "Nothing copied yet" : "Nothing found", cssClasses: ["qs-value"], marginTop: 24 }));
        }
        for (const entry of found.slice(0, SHOWN)) {
            const content = new Gtk.Box({ spacing: 12 });
            if (entry.image) {
                const picture = new Gtk.Picture({
                    contentFit: Gtk.ContentFit.COVER, widthRequest: 112, heightRequest: 64, canShrink: true,
                    cssClasses: ["clip-image"], overflow: Gtk.Overflow.HIDDEN, hexpand: false,
                });
                preview(entry, picture);
                content.append(picture);
                content.append(new Gtk.Label({ label: entry.image, xalign: 0, hexpand: true, cssClasses: ["qs-value"] }));
            } else {
                content.append(new Gtk.Label({
                    label: entry.text.trim(), xalign: 0, wrap: true, wrapMode: Pango.WrapMode.WORD_CHAR, lines: 2,
                    ellipsize: Pango.EllipsizeMode.END, hexpand: true, maxWidthChars: 1,
                }));
            }
            const button = new Gtk.Button({ child: content, hexpand: true, cssClasses: ["qs-row", "qs-click"] });
            button.connect("clicked", () => copy(entry));
            rows.push(button);
            const row = new Gtk.Box({ spacing: 4 });
            row.append(button);
            if (!entry.image) {
                const pin = iconButton(entry.pin ? "\u{F0403}" : "\u{F0931}", {
                    tooltipText: entry.pin ? "Unpin" : "Keep on top", valign: Gtk.Align.CENTER,
                    cssClasses: entry.pin ? ["qs-small-button", "clip-pinned"] : ["qs-small-button"],
                });
                pin.connect("clicked", async () => {
                    try {
                        // the whole text, the list only has its beginning
                        const text = entry.pin ? entry.text : await execAsync(["cliphist", "decode", entry.id]);
                        pins = entry.pin ? pins.filter(other => other !== text) : [text, ...pins.filter(other => other !== text)];
                        writePins(pins);
                        fill();
                    } catch (err) {
                        print("clipboard: pinning failed:", err);
                    }
                });
                row.append(pin);
            }
            if (entry.pin) {
                list.append(row);
                continue;
            }
            const bin = iconButton("\u{F01B4}", { tooltipText: "Remove", cssClasses: ["qs-small-button"], valign: Gtk.Align.CENTER });
            bin.connect("clicked", () => {
                feed(["cliphist", "delete"], entry.line);
                entries = entries.filter(other => other !== entry);
                fill();
            });
            row.append(bin);
            list.append(row);
        }
        mark(0, false);
        scroll.get_vadjustment().set_value(0);
    };
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE });
    keys.connect("key-pressed", (_controller, keyval) => {
        const step = keyval === Gdk.KEY_Down ? 1 : keyval === Gdk.KEY_Up ? -1 : 0;
        if (step === 0) return false;
        mark(marked + step);
        return true;
    });
    modal.window.add_controller(keys);
    clear.connect("clicked", async () => {
        if (clear.get_label() === "Clear") {
            clear.set_label("Really clear?");
            clear.add_css_class("clip-sure");
            return;
        }
        try {
            await execAsync(["cliphist", "wipe"]);
            entries = [];
        } catch (err) {
            print("clipboard: clearing failed:", err);
        }
        clear.set_label("Clear");
        clear.remove_css_class("clip-sure");
        fill();
    });
    search.connect("search-changed", fill);
    search.connect("stop-search", () => modal.close());
    search.connect("activate", () => {
        const entry = matching()[marked];
        if (entry) copy(entry);
    });
    search.set_key_capture_widget(modal.window);
    search.grab_focus();
    try {
        entries = (await execAsync(["cliphist", "list"])).split("\n").filter(line => line.includes("\t")).map(parse);
    } catch (err) {
        print("clipboard: reading the history failed:", err);
    }
    if (open === modal) fill();
}
