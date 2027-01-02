// Music downloader: paste a link, get an mp3 in ~/Music (yt-dlp).
// Styled like the quick settings panel; the island shows the progress while
// a download runs, the panel lists the latest downloads.
import GObject from "gnim/gobject";
import Island from "../island";
import { iconButton, tabular } from "../iconLabel";
import { Gtk } from "ags/gtk4";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import Notifd from "gi://AstalNotifd?version=0.1";

const MUSIC_DIR = GLib.build_filenamev([GLib.get_home_dir(), "Music"]);
const RECENT_COUNT = 3;
const ICON = "󰇚";

Gio._promisify(Gio.File.prototype, "enumerate_children_async", "enumerate_children_finish");
Gio._promisify(Gio.FileEnumerator.prototype, "next_files_async", "next_files_finish");
Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");

type State = "idle" | "downloading" | "converting" | "done" | "error";

function notify(summary: string, body = "") {
    Notifd.send_notification(new Notifd.Notification({ appName: "Music Downloader", summary, body }), () => { });
}

export default class MusicDownloader extends Island {
    private linkEntry: Gtk.Entry
    private nameEntry: Gtk.Entry
    private actionButton: Gtk.Button
    private progressRevealer: Gtk.Revealer
    private progressTitle: Gtk.Label
    private progressStage: Gtk.Label
    private progressBar: Gtk.ProgressBar
    private statusLabel: Gtk.Label
    private recentBox: Gtk.Box
    private recentSection: Gtk.Box
    private proc: Gio.Subprocess | null = null
    private state: State = "idle"
    private lastError: string = ""

    constructor() {
        super(ICON);
        this.islandLabel.set_use_markup(true);
        this.popoverBox!.add_css_class("qs-panel");
        this.popoverBox!.set_spacing(12);
        try {
            Gio.File.new_for_path(MUSIC_DIR).make_directory_with_parents(null);
        } catch {
            // already there
        }

        // header: title and a button that opens the music folder
        const header = new Gtk.Box({ spacing: 8 });
        header.append(new Gtk.Label({ label: "Music download", cssClasses: ["qs-title"], hexpand: true, xalign: 0 }));
        const folderButton = iconButton("󰉋", { tooltipText: "Open ~/Music", cssClasses: ["qs-power"] });
        folderButton.connect("clicked", () => this.open(MUSIC_DIR));
        header.append(folderButton);
        this.popoverBox!.append(header);

        // link, with a paste button inside the field
        this.linkEntry = new Gtk.Entry({
            placeholderText: "Paste a link",
            cssClasses: ["dl-entry"],
            hexpand: true,
            secondaryIconName: "edit-paste-symbolic",
            secondaryIconTooltipText: "Paste",
        });
        this.linkEntry.connect("icon-press", () => this.pasteLink(true));
        this.linkEntry.connect("changed", () => this.syncButton());
        this.linkEntry.connect("activate", () => this.onAction());
        this.popoverBox!.append(this.linkEntry);

        // optional file name, the extension is always .mp3
        const nameRow = new Gtk.Box({ cssClasses: ["dl-entry", "dl-name-row"] });
        this.nameEntry = new Gtk.Entry({ placeholderText: "File name (optional)", hexpand: true, cssClasses: ["dl-inner-entry"] });
        this.nameEntry.connect("activate", () => this.onAction());
        nameRow.append(this.nameEntry);
        nameRow.append(new Gtk.Label({ label: ".mp3", cssClasses: ["dl-suffix"] }));
        this.popoverBox!.append(nameRow);

        this.actionButton = new Gtk.Button({ label: "Download", cssClasses: ["dl-button", "dl-primary"] });
        this.actionButton.connect("clicked", () => this.onAction());
        this.popoverBox!.append(this.actionButton);

        // progress card
        this.progressTitle = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["dl-track"] });
        this.progressStage = new Gtk.Label({ xalign: 0, cssClasses: ["dl-stage"] });
        this.progressBar = new Gtk.ProgressBar({ cssClasses: ["dl-progress"] });
        const card = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["dl-card"] });
        card.append(this.progressTitle);
        card.append(this.progressBar);
        card.append(this.progressStage);
        this.progressRevealer = new Gtk.Revealer({ transitionType: Gtk.RevealerTransitionType.SLIDE_DOWN, child: card });
        this.popoverBox!.append(this.progressRevealer);

        this.statusLabel = new Gtk.Label({ xalign: 0, wrap: true, visible: false, cssClasses: ["dl-status"] });
        this.popoverBox!.append(this.statusLabel);

        // latest downloads
        this.recentBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 });
        this.recentSection = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["qs-group"] });
        this.recentSection.append(new Gtk.Label({ label: "Recent", halign: Gtk.Align.START, cssClasses: ["qs-group-title"] }));
        this.recentSection.append(this.recentBox);
        this.popoverBox!.append(this.recentSection);

        // on opening: refresh the list, take a link from the clipboard
        this.popover!.connect("show", () => {
            this.refreshRecent();
            if (this.state !== "downloading" && this.state !== "converting" && this.linkEntry.get_text() === "") {
                this.pasteLink(false);
            }
        });

        this.syncButton();
        this.refreshRecent();
    }

    // force: paste whatever text is there; else only a link (opening the panel)
    private pasteLink(force: boolean) {
        this.get_clipboard().read_text_async(null, (clipboard, result) => {
            try {
                const text = clipboard!.read_text_finish(result)?.trim() ?? "";
                if (force || /^https?:\/\//.test(text)) {
                    this.linkEntry.set_text(text);
                    this.linkEntry.set_position(-1);
                }
            } catch {
                // empty or non-text clipboard
            }
        });
    }

    private get running(): boolean {
        return this.state === "downloading" || this.state === "converting";
    }

    private onAction() {
        if (this.running) {
            this.proc?.force_exit();
            return;
        }
        const link = this.linkEntry.get_text().trim();
        if (link !== "") {
            this.download(link);
        }
    }

    private syncButton() {
        if (this.running) {
            this.actionButton.set_label("Cancel");
            this.actionButton.remove_css_class("dl-primary");
            this.actionButton.set_sensitive(true);
        } else {
            this.actionButton.set_label("Download");
            this.actionButton.add_css_class("dl-primary");
            this.actionButton.set_sensitive(this.linkEntry.get_text().trim() !== "");
        }
        this.linkEntry.set_sensitive(!this.running);
        this.nameEntry.set_sensitive(!this.running);
    }

    private setState(state: State, fraction = 0) {
        this.state = state;
        this.progressBar.set_fraction(fraction);
        switch (state) {
            case "downloading":
                this.progressStage.set_label(`Downloading · ${Math.round(fraction * 100)}%`);
                this.islandLabel.set_label(tabular(`${ICON}  ${Math.round(fraction * 100)}%`));
                break;
            case "converting":
                this.progressBar.set_fraction(1);
                this.progressStage.set_label("Converting to mp3…");
                this.islandLabel.set_label(tabular(`${ICON}  mp3`));
                break;
            default:
                this.islandLabel.set_label(ICON);
        }
        // one width for the whole download, the icon stays put on the left
        this.islandLabel.reserve(this.running ? [tabular(`${ICON}  100%`), tabular(`${ICON}  mp3`)] : [], "start");
        if (this.running) {
            this.islandLabel.add_css_class("glow-color");
        } else {
            this.islandLabel.remove_css_class("glow-color");
        }
        this.progressRevealer.set_reveal_child(this.running);
        this.syncButton();
    }

    private showStatus(text: string, ok: boolean) {
        this.statusLabel.set_label(text);
        this.statusLabel.set_visible(true);
        this.statusLabel.set_css_classes(["dl-status", ok ? "dl-status-ok" : "dl-status-error"]);
    }

    private download(url: string) {
        // a custom name without any extension, yt-dlp adds .mp3 after converting
        let name = this.nameEntry.get_text().trim().replace(/\//g, "-");
        if (name.toLowerCase().endsWith(".mp3")) {
            name = name.slice(0, -4);
        }
        const output = GLib.build_filenamev([MUSIC_DIR, name !== "" ? `${name}.%(ext)s` : "%(title)s.%(ext)s"]);

        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE,
        });
        try {
            this.proc = launcher.spawnv([
                "yt-dlp",
                "--no-playlist",
                "--newline",
                "--progress",
                "--no-simulate",
                "--print", "before_dl:TITLE %(title)s",
                "--print", "after_move:FILE %(filepath)s",
                "--progress-template", "download:PROGRESS %(progress._percent_str)s",
                "-f", "ba/best",
                "--extract-audio",
                "--audio-format", "mp3",
                "-o", output,
                url,
            ]);
        } catch (err) {
            this.showStatus(`Could not start yt-dlp: ${(err as Error).message}`, false);
            return;
        }

        this.lastError = "";
        this.statusLabel.set_visible(false);
        this.progressTitle.set_label(url);
        this.setState("downloading", 0);

        const proc = this.proc;
        const stream = new Gio.DataInputStream({ baseStream: proc.get_stdout_pipe()! });
        let file = "";
        this.readLines(stream, line => {
            if (line.startsWith("TITLE ")) {
                this.progressTitle.set_label(line.slice(6));
            } else if (line.startsWith("PROGRESS ")) {
                const value = Number.parseFloat(line.slice(9));
                if (!Number.isNaN(value)) {
                    // at 100% the download is done and the conversion starts
                    value >= 100 ? this.setState("converting") : this.setState("downloading", value / 100);
                }
            } else if (line.startsWith("FILE ")) {
                file = line.slice(5);
            } else if (line.startsWith("ERROR:")) {
                this.lastError = line.slice(6).trim();
            }
        });

        proc.wait_async(null, () => {
            this.proc = null;
            const cancelled = proc.get_if_signaled();
            if (proc.get_successful()) {
                const fileName = GLib.path_get_basename(file || this.progressTitle.get_label());
                this.setState("done");
                this.showStatus(`Saved ${fileName}`, true);
                this.linkEntry.set_text("");
                this.nameEntry.set_text("");
                this.refreshRecent();
                notify("Music download finished", fileName);
            } else if (cancelled) {
                this.setState("idle");
                this.showStatus("Download cancelled", false);
            } else {
                const reason = this.lastError || `yt-dlp exited with code ${proc.get_exit_status()}`;
                this.setState("error");
                this.showStatus(reason, false);
                notify("Music download failed", reason);
            }
        });
    }

    private async readLines(stream: Gio.DataInputStream, onLine: (line: string) => void) {
        try {
            while (true) {
                const [line] = await stream.read_line_async(GLib.PRIORITY_DEFAULT, null) as unknown as [string | null, number];
                if (line === null) {
                    return;
                }
                onLine(line.trim());
            }
        } catch (err) {
            print("music downloader: reading yt-dlp output failed:", err);
        }
    }

    // the newest mp3 files in ~/Music, click one to play it
    private async refreshRecent() {
        let files: Gio.FileInfo[] = [];
        try {
            const enumerator = await Gio.File.new_for_path(MUSIC_DIR).enumerate_children_async(
                "standard::name,standard::display-name,time::modified",
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
            while (true) {
                const batch = await enumerator.next_files_async(50, GLib.PRIORITY_DEFAULT, null);
                if (batch.length === 0) break;
                files.push(...batch.filter(info => info.get_name().toLowerCase().endsWith(".mp3")));
            }
        } catch (err) {
            print("music downloader: listing ~/Music failed:", err);
        }
        files.sort((a, b) => (b.get_modification_date_time()?.to_unix() ?? 0) - (a.get_modification_date_time()?.to_unix() ?? 0));

        let child = this.recentBox.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.recentBox.remove(child);
            child = next;
        }
        for (const info of files.slice(0, RECENT_COUNT)) {
            const path = GLib.build_filenamev([MUSIC_DIR, info.get_name()]);
            const button = new Gtk.Button({ cssClasses: ["qs-row", "dl-recent"], tooltipText: "Play" });
            const row = new Gtk.Box({ spacing: 10 });
            row.append(new Gtk.Label({ label: "󰎈", cssClasses: ["dl-recent-icon"] }));
            row.append(new Gtk.Label({
                label: info.get_display_name().replace(/\.mp3$/i, ""),
                ellipsize: Pango.EllipsizeMode.END,
                xalign: 0,
                hexpand: true,
                maxWidthChars: 1,
            }));
            button.set_child(row);
            button.connect("clicked", () => this.open(path));
            this.recentBox.append(button);
        }
        this.recentSection.set_visible(files.length > 0);
    }

    private open(path: string) {
        try {
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), null);
            this.popover!.popdown();
        } catch (err) {
            this.showStatus(`Could not open ${GLib.path_get_basename(path)}`, false);
        }
    }
}

GObject.registerClass({ GTypeName: "MusicDownloader" }, MusicDownloader);
