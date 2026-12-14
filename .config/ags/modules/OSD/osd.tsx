import { timeout, Timer } from "ags/time";
import Astal from "gi://Astal?version=4.0";
import Wp from "gi://AstalWp?version=0.1";
import Gdk from "gi://Gdk?version=4.0";
import GObject from "gi://GObject?version=2.0";
import Gtk from "gi://Gtk?version=4.0";
import { Accessor, createBinding, createState, Setter } from "gnim";

class OsdWindowClass extends Astal.Window {
    private _revealer: Gtk.Revealer;
    private _DISPLAY_TIME: number = 1500;
    private _containerBox: Gtk.Box;
    private _hideTimeout?: Timer;
    private _soundBox: SoundOsdBox;
    private _brightnessBox?: Gtk.Box;
    private _brightnessIcon?: Gtk.Label;
    private _brightnessValue?: Gtk.Label;
    private _brightnessScale?: Gtk.Scale;
    // future refactor: put labels and possibly other widgets
    // into a map and assign according to the triggered osd the
    // widgets

    constructor(monitor: Gdk.Monitor) {
        super({
            name: "osd",
            keymode: Astal.Keymode.NONE,
            layer: Astal.Layer.OVERLAY,
            exclusivity: Astal.Exclusivity.IGNORE,
            anchor: Astal.WindowAnchor.BOTTOM,
            gdkmonitor: monitor,
        });

        // setup attributes
        this._soundBox = new SoundOsdBox();
        this._revealer = new Gtk.Revealer({
            transitionType: Gtk.RevealerTransitionType.CROSSFADE,
            transitionDuration: 500,
        });
        this._revealer.set_reveal_child(false);

        timeout(100, () => {
            this.initOsd();
        });

        //setup widget
        this._containerBox = new Gtk.Box({
            hexpand: false,
            vexpand: false,
        });
        this._containerBox.append(this._soundBox);
        this._containerBox.add_css_class("overlay-container");
        this._revealer.set_child(this._containerBox);
        this.set_child(this._revealer);
    }

    // connect all signalhandlers
    private initOsd() {
        if (this._soundBox.speakers) {
            this._soundBox.speakers.connect("notify::volume", () => this.triggerVolumeChangeOsd())
            this._soundBox.speakers.connect("notify::mute", () => {
                // unmuting shows the volume again instead of "Muted"
                if (this._soundBox.speakers.get_mute()) {
                    this.triggerMuteOsd();
                } else {
                    this.triggerVolumeChangeOsd();
                }
            })
        }
    }

    // trigger for volume changes
    private triggerVolumeChangeOsd() {
        this.cleanContainerBox();
        this._containerBox.append(this._soundBox.soundBox);
        this.resize();
        this.showOsd();
    }

    // reset the container box to be empty for new OSD 
    private cleanContainerBox() {
        let child = this._containerBox.get_last_child();
        if (child) {
            this._containerBox.remove(child);
        }
    }

    // resize if some representation exceeded minimum width
    private resize() {
        this.queue_resize();
        this._containerBox.queue_resize();
        this.set_default_size(-1, -1);
    }

    // brightness OSD (`ags request osd brightness`, brightness keys in keybinds.lua)
    public showBrightness(percent: number) {
        if (!this._brightnessBox) {
            this._brightnessIcon = new Gtk.Label({ label: "\u{F00E0}" });
            this._brightnessValue = new Gtk.Label();
            this._brightnessScale = new Gtk.Scale({
                showFillLevel: true,
                drawValue: false,
                sensitive: false,
                hexpand: true,
                widthRequest: 200,
            });
            this._brightnessScale.set_range(0, 100);
            this._brightnessScale.add_css_class("volume-scale");
            const top = new Gtk.Box({ spacing: 8, marginStart: 5, marginEnd: 5 });
            top.append(this._brightnessIcon);
            top.append(new Gtk.Label({ label: "Brightness", marginStart: 16 }));
            top.append(new Gtk.Box({ hexpand: true }));
            top.append(this._brightnessValue);
            this._brightnessBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
            this._brightnessBox.append(top);
            this._brightnessBox.append(this._brightnessScale);
        }
        this._brightnessValue!.set_label(String(percent));
        this._brightnessScale!.set_value(percent);
        this._brightnessScale!.set_fill_level(percent);
        this.cleanContainerBox();
        this._containerBox.append(this._brightnessBox);
        this.resize();
        this.showOsd();
    }

    // sound mute OSD
    private triggerMuteOsd() {
        this.cleanContainerBox();
        this._containerBox.append(this._soundBox.muteBox())
        this.showOsd();
    }

    // show OSD 
    private showOsd() {
        this.set_visible(true);
        this._revealer.set_reveal_child(true);
        this._hideTimeout?.cancel();
        this._hideTimeout = timeout(this._DISPLAY_TIME, () => {
            this._revealer.set_reveal_child(false);
            this.set_visible(false);
        });
    }
}

class SoundOsdBox extends Gtk.Box {

    private _speakers: Wp.Endpoint;
    private _volume: Gtk.Label;
    private _volumeScale: Gtk.Scale;
    private _spacedBox: Gtk.Box;
    private _deviceName: Gtk.Label;
    private _icon: Gtk.Label;

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL });
        const wirePlumber = Wp.get_default();
        this._speakers = wirePlumber.get_default_speaker();
        this._volume = new Gtk.Label();
        this._deviceName = new Gtk.Label();
        this._icon = new Gtk.Label();
        let startBox = new Gtk.Box({ spacing: 24 });
        startBox.append(this._icon);
        startBox.append(this._deviceName);

        // spaced box [{ICON DEVICENAME} SPACE VOLUME]
        this._spacedBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            marginStart: 5,
            marginEnd: 5,
            halign: Gtk.Align.FILL,
        });
        const spacer = new Gtk.Box({ hexpand: true });
        this._spacedBox.append(startBox);
        this._spacedBox.append(spacer);
        this._spacedBox.append(this._volume);

        // setup sound
        this._volumeScale = new Gtk.Scale({
            showFillLevel: true,
            drawValue: false,
            sensitive: false,
            hexpand: true,
            halign: Gtk.Align.FILL,
            widthRequest: 200,
        });
        this._volumeScale.set_range(0, 140);
        this._volumeScale.add_css_class("volume-scale");
        this.append(this._spacedBox);
        this.append(this._volumeScale);
    }
    get speakers() {
        return this._speakers
    }

    get soundBox() {
        // update centerBox
        let volume = this.speakers.get_volume() * 100;
        this._volume.set_label(volume.toFixed(0).toString());
        let deviceName = this.speakers.get_description()?.split(" ").slice(0, 2).join(" ");
        this._deviceName.set_label(deviceName || "Undefined");
        let icon = this.getVolumeIcon(volume);
        this._icon.set_label(icon);

        // update volumeScale
        this._volumeScale.set_value(volume);
        this._volumeScale.set_fill_level(volume);
        this._volumeScale.queue_resize();
        return this
    }

    private getVolumeIcon(volume: number) {
        let icon = "";
        if (volume >= 80) {
            icon = "";
        } else if (volume >= 15) {
            icon = "";
        }
        return icon;
    }

    public muteBox() {
        let volume = 0
        let deviceName = this.speakers.get_description()?.split(" ").slice(0, 2).join(" ");
        this._volumeScale.set_value(volume);
        this._volumeScale.set_fill_level(volume);
        this._volume.set_label(`${deviceName} Muted`)
        return this
    }
}

const OsdWindow = GObject.registerClass({
    GTypeName: "OnScreenDisplay",
}, OsdWindowClass);

GObject.registerClass({
    GTypeName: "OsdSoundController",
}, SoundOsdBox);

export default OsdWindow;
