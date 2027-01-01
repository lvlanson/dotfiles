// Quick settings: bar island showing bluetooth and volume, and a panel with
// power buttons, tiles (wifi, bluetooth, lights), volume sliders and
// the media players (modules/Media).
// The tiles and the device names open a sub-page inside the panel.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import { timeout, Timer } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import AstalWp from "gi://AstalWp";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import Island from "../island";
import IconLabel, { iconButton, tabular } from "../iconLabel";
import { toggleSettings } from "../Settings/settings";
import { HueMenu } from "../Hue/hue";
import { AudioDevices, BluetoothDevices, audioNames, endpointName } from "./devices";
import { AppMixer } from "./mixer";
import { percent, VOLUME_ICONS, volumeIcon } from "./volume";
import { network, strengthIcon, WIFI_OFF, wifiDevice, WifiNetworks } from "./wifi";
import { getSettings, onSettingsChanged } from "../Settings/store";
import { MediaPlayers } from "../Media/media";

const bluetooth = AstalBluetooth.get_default();
const audio = AstalWp.get_default()!.get_audio()!;

// how long shut down and restart must be held
const HOLD_TIME = 1000;

const LOCK_CMD = "~/.config/hypr/scripts/update-lock-wallpaper.sh; pidof hyprlock || hyprlock";

const MIC_ICONS = ["󰍭", "󰍬"];

// the island's level in tabular digits (all as wide as each other): the
// number doesn't shift sideways when one digit changes, 41% -> 45%
function islandPercent(value: number): string {
    return tabular(percent(value));
}

// a tile: icon, title and state line; "on" lights it up. A click opens its
// page, the round icon (or a right click anywhere) switches it on or off
class Tile {
    public widget: Gtk.Overlay
    private button: Gtk.Button
    private toggle: Gtk.Button
    private sub: Gtk.Label

    constructor(icon: string, private title: string, onOpen: () => void, onToggle: () => void) {
        this.button = new Gtk.Button({ cssClasses: ["qs-tile"], hexpand: true });
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 });
        // the icon button lies over this row, which keeps its height free
        box.append(new Gtk.Label({ label: "›", halign: Gtk.Align.END, cssClasses: ["qs-chevron", "qs-tile-top"] }));
        this.sub = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["qs-tile-sub"] });
        box.append(new Gtk.Label({ label: title, xalign: 0, cssClasses: ["qs-tile-title"] }));
        box.append(this.sub);
        this.button.set_child(box);
        this.button.connect("clicked", onOpen);

        // on top of the tile, not inside it: a button in a button would share its clicks and hover
        this.toggle = iconButton(icon, { cssClasses: ["qs-tile-toggle"], halign: Gtk.Align.START, valign: Gtk.Align.START });
        this.toggle.connect("clicked", onToggle);

        this.widget = new Gtk.Overlay({ hexpand: true });
        this.widget.set_child(this.button);
        this.widget.add_overlay(this.toggle);
        const rightClick = new Gtk.GestureClick({ button: 3 });
        rightClick.connect("pressed", onToggle);
        this.widget.add_controller(rightClick);
    }

    public update(on: boolean, sub: string) {
        this.sub.set_label(sub);
        this.sub.set_tooltip_text(sub);
        this.toggle.set_tooltip_text(`Switch ${this.title} ${on ? "off" : "on"}`);
        if (on) {
            this.widget.add_css_class("qs-lit");
            this.button.add_css_class("qs-tile-on");
        } else {
            this.widget.remove_css_class("qs-lit");
            this.button.remove_css_class("qs-tile-on");
        }
    }
}

// a card for the default speaker or microphone: the device's name, which opens
// the device page, above its slider. Follows default device changes
class EndpointSlider {
    public box: Gtk.Box
    public device: Gtk.Button
    private icon: Gtk.Button & { icon: IconLabel }
    private scale: Gtk.Scale
    private value: Gtk.Label
    private deviceLabel: Gtk.Label
    private endpoint: AstalWp.Endpoint | null = null
    private handlers: Array<number> = []
    private updating: boolean = false

    constructor(private kind: "speaker" | "microphone", private onChange?: () => void) {
        this.box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["qs-channel"] });

        this.deviceLabel = new Gtk.Label({ ellipsize: Pango.EllipsizeMode.END, hexpand: true, xalign: 0 });
        this.device = new Gtk.Button({ cssClasses: ["qs-channel-device"] });
        const deviceBox = new Gtk.Box({ spacing: 8 });
        deviceBox.append(this.deviceLabel);
        deviceBox.append(new Gtk.Label({ label: "›", cssClasses: ["qs-chevron"] }));
        this.device.set_child(deviceBox);
        this.box.append(this.device);

        const row = new Gtk.Box({ spacing: 8 });
        this.icon = iconButton("", { cssClasses: ["qs-slider-icon"], tooltipText: "Mute" });
        // starts at the left edge of the name above and stays put when its glyph changes
        this.icon.icon.reserve(kind === "speaker" ? VOLUME_ICONS : MIC_ICONS, "start");
        this.scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1);
        this.scale.set_hexpand(true);
        this.scale.add_css_class("qs-scale");
        this.value = new Gtk.Label({ cssClasses: ["qs-value"], widthChars: 6, xalign: 1 });
        row.append(this.icon);
        row.append(this.scale);
        row.append(this.value);
        this.box.append(row);

        this.icon.connect("clicked", () => this.endpoint?.set_mute(!this.endpoint.get_mute()));
        this.scale.connect("value-changed", () => {
            if (!this.updating && this.endpoint) {
                this.endpoint.set_volume(this.scale.get_value() / 100);
            }
        });

        audio.connect(`notify::default-${kind}`, () => this.bind());
        audioNames.emitter.connect("changed", () => this.sync());
        this.bind();
    }

    public get current(): AstalWp.Endpoint | null {
        return this.endpoint;
    }

    private bind() {
        for (const id of this.handlers) {
            this.endpoint?.disconnect(id);
        }
        this.endpoint = this.kind === "speaker" ? audio.get_default_speaker() : audio.get_default_microphone();
        this.handlers = this.endpoint ? [
            this.endpoint.connect("notify::volume", () => this.sync()),
            this.endpoint.connect("notify::mute", () => this.sync()),
            this.endpoint.connect("notify::description", () => this.sync()),
        ] : [];
        this.sync();
    }

    private sync() {
        const endpoint = this.endpoint;
        const volume = endpoint?.get_volume() ?? 0;
        const mute = endpoint?.get_mute() ?? true;
        this.updating = true;
        try {
            this.scale.set_value(Math.min(volume, 1) * 100);
        } finally {
            this.updating = false;
        }
        this.icon.icon.set_label(this.kind === "speaker" ? volumeIcon(volume, mute) : (mute ? "󰍭" : "󰍬"));
        this.icon.set_tooltip_text(mute ? "Unmute" : "Mute");
        this.value.set_label(!endpoint ? "" : mute ? "Muted" : percent(volume));
        const name = endpointName(endpoint);
        this.deviceLabel.set_label(name);
        this.device.set_tooltip_text(name);
        if (mute) {
            this.box.add_css_class("qs-muted");
        } else {
            this.box.remove_css_class("qs-muted");
        }
        this.onChange?.();
    }
}

let instance: QuickSettings | null = null;

// `ags request quicksettings [wifi|output]`: opens / closes the panel, optionally on a page
export function toggleQuickSettings(page?: string) {
    instance?.toggle(page);
}

export default class QuickSettings extends Island {
    private stack: Gtk.Stack
    private speaker: EndpointSlider
    private microphone: EndpointSlider
    private btTile: Tile
    private wifiTile: Tile
    private wifiPage: WifiNetworks
    private lightsTile: Tile
    private btDevices: BluetoothDevices
    private outputs: AudioDevices
    private mixer: AppMixer
    private inputs: AudioDevices
    private hueMenu: HueMenu
    private islandParts: Gtk.Box
    private islandWifi = new IconLabel()
    private islandBt = new IconLabel()
    private islandVolume = new IconLabel()
    private islandPercent = new IconLabel()

    constructor() {
        super("");
        // one label per part instead of glyphs joined by spaces: each icon is
        // centred by what it draws (the speaker glyphs keep room for waves on
        // the right), the gaps come from the CSS (.qs-island)
        this.islandLabel.set_visible(false);
        this.islandParts = new Gtk.Box({ cssClasses: ["qs-island"] });
        for (const part of [this.islandWifi, this.islandBt, this.islandVolume, this.islandPercent]) this.islandParts.append(part);
        // the same width at any volume: the icon as wide as its widest glyph
        // (the speaker stays put, its waves grow to the right), the level as
        // wide as "100%" with the number on the right
        this.islandVolume.reserve(VOLUME_ICONS, "start");
        this.islandPercent.set_use_markup(true);
        this.islandPercent.reserve([tabular("100%")], "end");
        this.append(this.islandParts);
        this.popover!.set_halign(Gtk.Align.END);
        this.popoverBox!.add_css_class("qs-panel");
        // the rename entries need keyboard input
        this.setKeyboardFocus();

        this.stack = new Gtk.Stack({
            transitionType: Gtk.StackTransitionType.SLIDE_LEFT_RIGHT,
            transitionDuration: 150,
            vhomogeneous: false,
            interpolateSize: true,
        });
        this.popoverBox!.append(this.stack);

        // sub-pages
        this.btDevices = new BluetoothDevices();
        this.outputs = new AudioDevices("speaker");
        this.inputs = new AudioDevices("microphone");
        this.mixer = new AppMixer();
        this.hueMenu = new HueMenu();
        instance = this;
        this.wifiPage = new WifiNetworks();
        this.stack.add_named(this.subPage("Wi-Fi", this.wifiPage), "wifi");
        this.stack.add_named(this.subPage("Bluetooth", this.btDevices), "bluetooth");
        this.stack.add_named(this.subPage("Lights", this.hueMenu, false), "lights");
        this.stack.add_named(this.subPage("Output", this.outputPage()), "output");
        this.stack.add_named(this.subPage("Input", this.inputs), "input");

        // main page
        this.wifiTile = new Tile("󰖩", "Wi-Fi", () => {
            this.wifiPage.open();
            this.stack.set_visible_child_name("wifi");
        }, () => {
            const wifi = wifiDevice();
            wifi?.set_enabled(!wifi.get_enabled());
        });
        this.btTile = new Tile("󰂯", "Bluetooth", () => {
            this.btDevices.refresh();
            this.stack.set_visible_child_name("bluetooth");
        }, () => bluetooth.get_adapter()?.set_powered(!bluetooth.get_is_powered()));
        const openLights = () => {
            this.hueMenu.refresh();
            this.stack.set_visible_child_name("lights");
        };
        // without a paired bridge there is nothing to switch: the page offers the pairing
        this.lightsTile = new Tile("󰌵", "Lights", openLights, () => {
            if (!this.hueMenu.togglePower()) openLights();
        });
        this.speaker = new EndpointSlider("speaker", () => this.syncIsland());
        this.microphone = new EndpointSlider("microphone");
        this.stack.add_named(this.mainPage(), "main");
        this.stack.set_visible_child_name("main");

        this.speaker.device.connect("clicked", () => this.stack.set_visible_child_name("output"));
        this.microphone.device.connect("clicked", () => this.stack.set_visible_child_name("input"));

        // live state
        bluetooth.connect("notify::is-powered", () => this.syncBluetooth());
        bluetooth.connect("notify::is-connected", () => this.syncBluetooth());
        this.hueMenu.connect("summary", (_: HueMenu, on: number, total: number) => {
            const sub = total < 0 ? "Not paired" : on === 0 ? "Off" : `${on} of ${total} on`;
            this.lightsTile.update(on > 0, sub);
        });
        this.lightsTile.update(false, "Loading…");
        this.syncBluetooth();

        // wifi: NetworkManager can come up after ags, the access point changes while roaming
        let boundWifi: unknown = null;
        const bindWifi = () => {
            const wifi = network.get_wifi();
            if (wifi && wifi !== boundWifi) {
                boundWifi = wifi;
                for (const prop of ["enabled", "ssid", "strength", "state", "device", "active-access-point"]) {
                    wifi.connect(`notify::${prop}`, () => this.syncWifi());
                }
            }
            this.syncWifi();
        };
        network.connect("notify::wifi", bindWifi);
        bindWifi();
        onSettingsChanged((_settings, changed) => {
            if (changed.includes("showWifi")) this.syncWifi();
        });

        // every opening starts on the main page
        this.popover!.connect("closed", () => {
            this.stack.set_visible_child_name("main");
            this.btDevices.stopScan();
            this.wifiPage.close();
            this.outputs.cancelRenames();
            this.inputs.cancelRenames();
            this.outputs.collapseHidden();
            this.inputs.collapseHidden();
            this.mixer.collapse();
        });
    }

    public toggle(page?: string) {
        const popover = this.popover!;
        if (popover.get_visible()) {
            popover.popdown();
            return;
        }
        popover.popup();
        if (page === "wifi") {
            this.wifiPage.open();
            this.stack.set_visible_child_name("wifi");
        } else if (page === "output") {
            this.stack.set_visible_child_name("output");
        }
    }

    // the applications' volumes above the output devices
    private outputPage(): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        page.append(this.mixer);
        // without applications the devices are alone and need no caption
        const caption = new Gtk.Label({ label: "DEVICES", xalign: 0, cssClasses: ["qs-section"] });
        this.mixer.bind_property("visible", caption, "visible", GObject.BindingFlags.SYNC_CREATE);
        page.append(caption);
        page.append(this.outputs);
        return page;
    }

    private mainPage(): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 16 });

        const header = new Gtk.Box({ spacing: 6 });
        header.append(new Gtk.Label({ label: "Quick settings", cssClasses: ["qs-title"], hexpand: true, xalign: 0 }));
        const gear = iconButton("\u{F0493}", { tooltipText: "Settings", cssClasses: ["qs-power"] });
        gear.connect("clicked", () => {
            this.popover!.popdown();
            toggleSettings();
        });
        header.append(gear);
        header.append(this.powerButton("󰌾", "Lock", LOCK_CMD, false));
        header.append(this.powerButton("󰒲", "Suspend", "systemctl suspend", false));
        header.append(this.powerButton("󰜉", "Hold to restart", "systemctl reboot", true));
        header.append(this.powerButton("󰐥", "Hold to shut down", "systemctl poweroff", true));
        page.append(header);

        const tiles = new Gtk.Box({ spacing: 8, homogeneous: true });
        tiles.append(this.wifiTile.widget);
        tiles.append(this.btTile.widget);
        tiles.append(this.lightsTile.widget);
        page.append(tiles);

        const sliders = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        sliders.append(this.speaker.box);
        sliders.append(this.microphone.box);
        page.append(sliders);

        // media players, hidden while none is open
        page.append(new MediaPlayers());
        return page;
    }

    // a sub-page with a back button. scrolls: false for content that scrolls by itself
    private subPage(title: string, content: Gtk.Widget, scrolls = true): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 });
        const header = new Gtk.Box({ spacing: 8 });
        const back = new Gtk.Button({ label: "‹", cssClasses: ["qs-back"], tooltipText: "Back" });
        back.connect("clicked", () => this.stack.set_visible_child_name("main"));
        header.append(back);
        header.append(new Gtk.Label({ label: title, cssClasses: ["qs-title"], xalign: 0 }));
        page.append(header);
        if (!scrolls) {
            page.append(content);
            return page;
        }

        const scroll = new Gtk.ScrolledWindow({
            hscrollbarPolicy: Gtk.PolicyType.NEVER,
            propagateNaturalHeight: true,
            maxContentHeight: 420,
            // the scrollbar gets its own space instead of covering the content
            overlayScrolling: false,
            cssClasses: ["qs-scroll"],
        });
        scroll.set_child(content);
        page.append(scroll);
        return page;
    }

    // hold: the command only runs after the button was held for HOLD_TIME
    private powerButton(icon: string, tooltip: string, cmd: string, hold: boolean): Gtk.Button {
        const button = iconButton(icon, { tooltipText: tooltip, cssClasses: ["qs-power"] });
        const run = () => {
            this.popover!.popdown();
            execAsync(["bash", "-c", cmd]).catch(err => print(tooltip, "failed:", err));
        };
        if (!hold) {
            button.connect("clicked", run);
            return button;
        }

        button.add_css_class("qs-power-hold");
        let timer: Timer | undefined;
        const cancel = () => {
            timer?.cancel();
            timer = undefined;
            button.remove_css_class("qs-holding");
        };
        const gesture = new Gtk.GestureClick();
        gesture.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
        gesture.connect("pressed", () => {
            // claim the press, or the button's own click gesture claims it and
            // this gesture gets "cancel" right away, aborting the hold
            gesture.set_state(Gtk.EventSequenceState.CLAIMED);
            cancel();
            button.add_css_class("qs-holding");
            timer = timeout(HOLD_TIME, () => {
                timer = undefined;
                button.remove_css_class("qs-holding");
                run();
            });
        });
        gesture.connect("released", cancel);
        // no "stopped": GestureClick emits it when the double-click timeout
        // runs out (~400ms), which would always abort the 1s hold
        gesture.connect("cancel", cancel);
        button.add_controller(gesture);
        return button;
    }

    private syncBluetooth() {
        const powered = bluetooth.get_is_powered();
        const connected = bluetooth.get_devices().filter(device => device.connected);
        let sub = "Off";
        if (powered) {
            sub = connected.length === 0 ? "On" : connected.length === 1 ? connected[0].alias : `${connected.length} devices`;
        }
        this.btTile.update(powered, sub);
        this.syncIsland();
    }

    private syncWifi() {
        const show = getSettings().showWifi;
        this.wifiTile.widget.set_visible(show);
        const wifi = wifiDevice();
        let sub = "Unavailable";
        if (wifi) {
            sub = !wifi.get_enabled() ? "Off" : wifi.get_ssid() || "Not connected";
        }
        this.wifiTile.update(wifi?.get_enabled() ?? false, sub);
        this.syncIsland();
    }

    // island: bluetooth state, volume icon and level
    private syncIsland() {
        if (!this.speaker) {
            return;
        }
        let wifi = "";
        const device = wifiDevice();
        if (getSettings().showWifi && device) {
            wifi = device.get_enabled() ? (device.get_ssid() ? strengthIcon(device.get_strength()) : "󰤯") : WIFI_OFF;
        }
        let bt = "";
        if (bluetooth.get_is_powered()) {
            bt = bluetooth.get_is_connected() ? "󰂱" : "󰂯";
        }
        const speaker = this.speaker.current;
        const volume = speaker?.get_volume() ?? 0;
        const mute = speaker?.get_mute() ?? true;
        this.islandWifi.set_label(wifi);
        this.islandWifi.set_visible(wifi !== "");
        this.islandBt.set_label(bt);
        this.islandBt.set_visible(bt !== "");
        this.islandVolume.set_label(volumeIcon(volume, mute));
        this.islandPercent.set_label(islandPercent(volume));
    }
}

GObject.registerClass({ GTypeName: "QuickSettings" }, QuickSettings);
