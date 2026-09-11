import GObject from "gnim/gobject";
import Island from "../island";
import { Gtk } from "ags/gtk4";
import { MenuButton } from "../utilities";
import Gio from "gi://Gio?version=2.0";
import GLib from "gi://GLib?version=2.0";
import Notifd from "gi://AstalNotifd?version=0.1";

const musicLocation = "~/Music/"

export default class MusicDownloader extends Island {
    downloadLinkText: Gtk.Entry
    fileNameText: Gtk.Entry
    progressLabel: Gtk.Label
    revealerProgress: Gtk.Revealer
    revealerError: Gtk.Revealer
    labelError: Gtk.Label
    progressBar: Gtk.ProgressBar

    constructor() {
        super(" ");
        this.popoverBox.add_css_class("popover-box");
        const file = Gio.File.new_for_path(musicLocation);
        if (!file.query_exists(null)) {
            file.make_directory_async(GLib.PRIORITY_DEFAULT, null, _ => {

            });
        }
        const textViewCss = ["glow-small", "rounded-small", "text-entry-padding"];
        const textViewOptions = {
            cssClasses: textViewCss,
            widthRequest: 400,
        }
        const linkLabel = new Gtk.Label({
            label: "Download Link:",
            halign: Gtk.Align.START,
        });

        this.revealerProgress = new Gtk.Revealer();
        const boxProgress = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL
        });
        this.progressBar = new Gtk.ProgressBar({
            fraction: 0.0,
            cssClasses: ["progressbar"],
            // text: "0.1",
            // showText: true,
        });
        this.progressLabel = new Gtk.Label({
            label: "0.0",
        });

        boxProgress.append(this.progressBar);
        boxProgress.append(this.progressLabel);

        this.revealerProgress.set_child(boxProgress);
        this.downloadLinkText = new Gtk.Entry(textViewOptions);

        this.revealerError = new Gtk.Revealer();
        this.labelError = new Gtk.Label();
        this.revealerError.set_child(this.labelError);

        const fileNameLabel = new Gtk.Label({
            label: "Optional Filename:",
            halign: Gtk.Align.START,
        });
        this.fileNameText = new Gtk.Entry(textViewOptions);
        this.fileNameText.set_placeholder_text("~/Music/..")

        const downloadButton = new MenuButton({ label: "Download" });
        downloadButton.connect("clicked", _ => {
            this.revealerError.set_reveal_child(false);
            const buffer = this.downloadLinkText.get_buffer()
            const link = buffer.get_text();
            this.downloadWithprogress(link)
        });

        this.popoverBox.append(linkLabel);
        this.popoverBox.append(this.downloadLinkText);
        this.popoverBox.append(fileNameLabel);
        this.popoverBox.append(this.fileNameText);
        this.popoverBox.append(downloadButton);
        this.popoverBox.append(this.revealerProgress);
        this.popoverBox.append(this.revealerError);

        this.setKeyboardFocus();
    }

    private downloadWithprogress(url: string) {
        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE,
        });

        this.progressBar.set_fraction(0.0);
        this.revealerProgress.set_reveal_child(true);

        let fileName = this.fileNameText.get_text();
        let proc: Gio.Subprocess;
        if (fileName.length > 0) {
            if (!fileName.endsWith(".mp3")) {
                fileName = fileName.lastIndexOf(".") !== -1 ? fileName.slice(0, fileName.lastIndexOf(".")) + ".mp3" : fileName + ".mp3";
            }
            proc = launcher.spawnv([
                "yt-dlp",
                "--newline",
                "--progress-template",
                "~%(progress._percent_str)s",
                "--extract-audio",
                "--audio-format",
                "mp3",
                "-o",
                `${musicLocation}/${fileName}`,
                url
            ]);
        } else {

            proc = launcher.spawnv([
                "yt-dlp",
                "--newline",
                "--progress-template",
                "~%(progress._percent_str)s",
                "-f",
                "ba/best",
                "--extract-audio",
                "--audio-format",
                "mp3",
                "-o",
                `${musicLocation}/%(title)s.%(ext)s`,
                url
            ]);
        }

        proc.wait_async(null, _ => {
            if (proc.get_successful()) {
                this.reset();
                Notifd.send_notification(new Notifd.Notification({
                    appName: "Music Downloader",
                    summary: "Music Download Finished",
                }), _ => { });

            } else {
                this.labelError.set_label(`Exited with ${proc.get_exit_status()}`);
                Notifd.send_notification(new Notifd.Notification({
                    appName: "Music Downloader",
                    summary: "Music Download Failed",
                    body: `Download Failed with yt-dlp Exit-Code ${proc.get_exit_status()}`,
                }), _ => { });
            }
        });
        const stdoutStream = new Gio.DataInputStream({
            base_stream: proc.get_stdout_pipe()!
        });

        this.processStream(stdoutStream);
    }

    private async processStream(stream: Gio.DataInputStream) {
        try {
            let [line, _] = await stream.read_line_async(GLib.PRIORITY_DEFAULT, null);
            while (line !== null) {
                const line_str = line as unknown as string;
                const progress = this.getProccessStatus(line_str);
                let extractionString = "";
                if (line_str.includes("ExtractAudio")) {
                    this.progressLabel.set_label(this.progressLabel.label + " Extracting Audio...");
                    return;
                } else if (line_str.includes("Deleting original file")) {
                    this.progressLabel.set_label("");
                    this.revealerProgress.set_reveal_child(false);
                }
                if (progress !== null) {
                    this.progressBar.set_fraction(progress / 100);
                    this.progressLabel.set_label(progress.toString() + extractionString);
                }
                [line, _] = await stream.read_line_async(GLib.PRIORITY_DEFAULT, null);
            }
        } catch (error) {
            const err = error as Error;
            this.labelError.set_label(err.toString());
        }
    }

    private getProccessStatus(line: string): number | null {
        if (line.indexOf("has already been downloaded") > -1) {
            this.labelError.set_label("File already exists.");
            this.revealerError.set_reveal_child(true);
        }
        if (line.startsWith("~")) {
            let end = line.indexOf("%");
            line = line.slice(1, end);
            return Number.parseFloat(line);
        }
        return null;
    }

    private reset(): void {
        this.revealerProgress.set_reveal_child(false);
        this.progressBar.set_fraction(0.0);
        this.progressLabel.set_label("0.0");
        this.downloadLinkText.set_text("");
        this.fileNameText.set_text("");
    }
}

GObject.registerClass({ GTypeName: "MusicDownloader" }, MusicDownloader);
