// Quick settings: bar island showing what uses the microphone, camera or
// screen, wifi, vpn, caffeine, bluetooth and volume, and a panel with the
// tiles (tiles.ts), volume sliders and the media players (modules/Media).
// The tiles and the device names open a sub-page inside the panel.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import { timeout } from "ags/time";
import AstalBluetooth from "gi://AstalBluetooth?version=0.1";
import AstalNotifd from "gi://AstalNotifd?version=0.1";
import AstalPowerProfiles from "gi://AstalPowerProfiles";
import AstalWp from "gi://AstalWp";
import GObject from "gnim/gobject";
import Pango from "gi://Pango?version=1.0";
import Island from "../island";
import IconLabel, { iconButton, tabular } from "../iconLabel";
import { toggleSettings } from "../Settings/settings";
import { HueMenu } from "../Hue/hue";
import { AudioDevices, BluetoothDevices, audioNames, batteryText, endpointName } from "./devices";
import { AppMixer } from "./mixer";
import { percent, VOLUME_ICONS, volumeIcon } from "./volume";
import { network, strengthIcon, WIFI_OFF, wifiDevice, WifiNetworks } from "./wifi";
import { VPN_ICON, VpnConnections } from "./vpn";
import { activeVpns, watchVpns } from "./vpnState";
import LevelSlider from "./levelSlider";
import { LargeTile, SmallTile, Tiles } from "./tiles";
import { caffeine, CAFFEINE_OFF, CAFFEINE_ON } from "../Caffeine/caffeine";
import { NIGHT_ICON, nightLightOn, onNightLightChanged, setNightLight } from "../NightLight/nightLight";
import { currentUses, watchUses } from "../Privacy/privacy";
import { GAME_ICON, gameModeOn, onGameModeChanged, setGameMode } from "../GameMode/gameMode";
import { isRecording, onRecordingChanged, RECORD_ICON, toggleRecording } from "../Recording/recording";
import { onQuietChanged, quietForAnHour, quietUntil } from "../Notifications/quiet";
import { confirmPower } from "../Power/power";
import { sectionLabel, toggleClass } from "../ui";
import { getSettings, onSettingsChanged, updateSettings } from "../Settings/store";
import { MediaPlayers } from "../Media/media";

const bluetooth = AstalBluetooth.get_default();
const audio = AstalWp.get_default()!.get_audio()!;

const LOCK_CMD = "~/.config/hypr/scripts/lock.sh";

// power profiles: what the tile calls them
const PROFILES: Record<string, { name: string, icon: string }> = {
    "power-saver": { name: "Power saver", icon: "\u{F032A}" },
    "balanced": { name: "Balanced", icon: "\u{F05D1}" },
    "performance": { name: "Performance", icon: "\u{F04C5}" },
};

// the island's shield: solid with a check while any VPN is up, else an empty
// crossed-out one (an open and a closed lock look the same at this size)
const VPN_ON = "\u{F0565}";
const VPN_OFF = "\u{F099C}";

const MIC_ICONS = ["󰍭", "󰍬"];

// the island's level in tabular digits (all as wide as each other): the
// number doesn't shift sideways when one digit changes, 41% -> 45%
function islandPercent(value: number): string {
    return tabular(percent(value));
}

// the slider of the default speaker or microphone, and a button that opens
// its device page. Follows default device changes
class EndpointSlider {
    public box = new Gtk.Box({ spacing: 8 })
    public device = iconButton("›", { cssClasses: ["qs-level-more"], valign: Gtk.Align.CENTER })
    private slider: LevelSlider
    private endpoint: AstalWp.Endpoint | null = null
    private handlers: Array<number> = []

    constructor(private kind: "speaker" | "microphone", private onChange?: () => void) {
        this.slider = new LevelSlider(
            volume => this.endpoint?.set_volume(volume),
            () => this.endpoint?.set_mute(!this.endpoint.get_mute()),
        );
        this.box.append(this.slider);
        this.box.append(this.device);
        audio.connect(`notify::default-${kind}`, () => this.bind());
        audioNames.emitter.connect("changed", () => this.sync());
        // the microphone has its colour only while something listens
        if (kind === "microphone") watchUses(() => this.sync());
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
        const icon = this.kind === "speaker" ? volumeIcon(volume, mute) : mute ? MIC_ICONS[0] : MIC_ICONS[1];
        const name = endpointName(endpoint);
        const users = this.kind === "microphone" ? currentUses().filter(use => use.what === "Microphone").map(use => use.app) : [];
        this.slider.setResting(this.kind === "microphone" && users.length === 0);
        this.slider.update(volume, mute, icon, [...users, name].join(" · "), !endpoint ? "" : mute ? "Muted" : percent(volume));
        this.device.set_tooltip_text(`${name}\nChoose another ${this.kind === "speaker" ? "output" : "microphone"}`);
        this.onChange?.();
    }
}

let instance: QuickSettings | null = null;

// `ags request quicksettings [wifi|vpn|output]`: opens / closes the panel, optionally on a page
export function toggleQuickSettings(page?: string) {
    instance?.toggle(page);
}

// `ags request vpn add <file>`: adds a WireGuard or OpenVPN file
export async function addVpnFile(path: string): Promise<string> {
    return await instance?.addVpnFile(path) ?? "failed: no quick settings";
}

export default class QuickSettings extends Island {
    private stack: Gtk.Stack
    private speaker: EndpointSlider
    private microphone: EndpointSlider
    private tiles: Tiles
    private editButton = iconButton("\u{F03EB}", { tooltipText: "Choose the tiles", cssClasses: ["qs-power"] })
    private editing = false
    private btTile: LargeTile
    private wifiTile: LargeTile
    private wifiPage: WifiNetworks
    private vpnTile: LargeTile
    private vpnPage: VpnConnections
    private lightsTile: LargeTile
    private btDevices: BluetoothDevices
    private outputs: AudioDevices
    private mixer: AppMixer
    private inputs: AudioDevices
    private hueMenu: HueMenu
    private islandParts: Gtk.Box
    private islandWifi = new IconLabel()
    private islandVpn = new IconLabel(VPN_OFF)
    private islandCaffeine = new IconLabel(CAFFEINE_OFF)
    private islandUse = new Gtk.Box({ cssClasses: ["qs-use"], valign: Gtk.Align.CENTER, visible: false })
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
        for (const part of [this.islandUse, this.islandWifi, this.islandVpn, this.islandCaffeine, this.islandBt, this.islandVolume, this.islandPercent]) this.islandParts.append(part);
        // the same width at any volume: the icon as wide as its widest glyph
        // (the speaker stays put, its waves grow to the right), the level as
        // wide as two digits. Room for "100%" would be a hole next to the speaker
        this.islandVolume.reserve(VOLUME_ICONS, "start");
        this.islandVpn.reserve([VPN_ON, VPN_OFF]);
        this.islandCaffeine.reserve([CAFFEINE_ON, CAFFEINE_OFF]);
        this.islandPercent.set_use_markup(true);
        this.islandPercent.reserve([tabular("88%")], "end");
        this.append(this.islandParts);
        this.popover!.set_halign(Gtk.Align.END);
        this.popoverBox!.add_css_class("qs-panel");

        this.stack = new Gtk.Stack({
            transitionType: Gtk.StackTransitionType.SLIDE_LEFT_RIGHT,
            transitionDuration: 200,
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
        this.vpnPage = new VpnConnections(
            (on, sub) => {
                this.vpnTile?.update(on ? "on" : "off", sub);
                this.syncIsland();
            },
            open => open ? this.openVpn() : this.popover!.popdown(),
        );
        this.stack.add_named(this.subPage("VPN", this.vpnPage), "vpn");
        this.stack.add_named(this.subPage("Bluetooth", this.btDevices), "bluetooth");
        this.stack.add_named(this.subPage("Lights", this.hueMenu, false), "lights");
        this.stack.add_named(this.subPage("Output", this.outputPage()), "output");
        this.stack.add_named(this.subPage("Input", this.inputs), "input");
        this.stack.add_named(this.subPage("Power", this.powerPage()), "power");

        // main page
        this.wifiTile = new LargeTile("wifi", "󰖩", "Wi-Fi", () => {
            this.wifiPage.open();
            this.stack.set_visible_child_name("wifi");
        }, () => {
            const wifi = wifiDevice();
            wifi?.set_enabled(!wifi.get_enabled());
        });
        this.vpnTile = new LargeTile("vpn", VPN_ICON, "VPN", () => this.openVpn(), () => {
            if (!this.vpnPage.togglePower()) this.openVpn();
        });
        this.vpnPage.open();
        this.btTile = new LargeTile("bluetooth", "󰂯", "Bluetooth", () => {
            this.btDevices.refresh();
            this.stack.set_visible_child_name("bluetooth");
        }, () => bluetooth.get_adapter()?.set_powered(!bluetooth.get_is_powered()));
        const openLights = () => {
            this.hueMenu.refresh();
            this.stack.set_visible_child_name("lights");
        };
        // without a paired bridge there is nothing to switch: the page offers the pairing
        this.lightsTile = new LargeTile("lights", "󰌵", "Lights", openLights, () => {
            if (!this.hueMenu.togglePower()) openLights();
        });
        this.tiles = new Tiles([this.wifiTile, this.vpnTile, this.btTile, this.lightsTile, ...this.smallTiles()]);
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
            this.lightsTile.update(on > 0 ? "on" : "off", sub);
        });
        this.lightsTile.update("off", "Loading…");
        this.syncBluetooth();
        bluetooth.connect("device-added", (_, device) => this.watchBattery(device));
        for (const device of bluetooth.get_devices()) this.watchBattery(device);
        watchVpns(() => this.syncIsland());
        watchUses(() => this.syncIsland());
        caffeine.onChange(() => this.syncIsland());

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
            if (!changed.includes("tiles")) return;
            this.tiles.arrange();
            this.syncIsland();
        });

        // every opening starts on the main page
        this.popover!.connect("closed", () => {
            this.stack.set_visible_child_name("main");
            this.setEditing(false);
            this.btDevices.stopScan();
            this.wifiPage.close();
            this.vpnPage.close();
            this.outputs.cancelRenames();
            this.inputs.cancelRenames();
            this.outputs.collapseHidden();
            this.inputs.collapseHidden();
            this.mixer.collapse();
            this.hueMenu.foldScenes();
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
        } else if (page === "vpn") {
            this.openVpn();
        } else if (page && this.stack.get_child_by_name(page)) {
            this.stack.set_visible_child_name(page);
        }
    }

    public addVpnFile(path: string): Promise<string> {
        return this.vpnPage.addFile(path);
    }

    private openVpn() {
        this.popover!.popup();
        this.vpnPage.open();
        this.stack.set_visible_child_name("vpn");
    }

    // the applications' volumes above the output devices
    private outputPage(): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
        page.append(this.mixer);
        // without applications the devices are alone and need no caption
        const caption = sectionLabel("Devices");
        this.mixer.bind_property("visible", caption, "visible", GObject.BindingFlags.SYNC_CREATE);
        page.append(caption);
        page.append(this.outputs);
        return page;
    }

    private mainPage(): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 16 });

        const header = new Gtk.Box({ spacing: 8 });
        header.append(new Gtk.Label({ label: "Quick settings", cssClasses: ["qs-title"], hexpand: true, xalign: 0 }));
        this.editButton.connect("clicked", () => this.setEditing(!this.editing));
        header.append(this.editButton);
        const gear = iconButton("\u{F0493}", { tooltipText: "Settings", cssClasses: ["qs-power"] });
        gear.connect("clicked", () => {
            this.popover!.popdown();
            toggleSettings();
        });
        header.append(gear);
        const power = iconButton("\u{F0425}", { tooltipText: "Lock, suspend, log out, shut down", cssClasses: ["qs-power"] });
        power.connect("clicked", () => this.stack.set_visible_child_name("power"));
        header.append(power);
        page.append(header);
        page.append(this.tiles);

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
        const back = new Gtk.Button({ label: "‹", cssClasses: ["qs-back"], tooltipText: "Back", valign: Gtk.Align.CENTER });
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
            cssClasses: ["qs-scroll"],
        });
        scroll.set_child(content);
        page.append(scroll);
        return page;
    }

    private setEditing(editing: boolean) {
        this.editing = editing;
        this.tiles.setEditing(editing);
        this.editButton.icon.set_label(editing ? "\u{F012C}" : "\u{F03EB}");
        this.editButton.set_tooltip_text(editing ? "Done" : "Choose the tiles");
        toggleClass(this.editButton, "qs-power-on", editing);
    }

    // one click switches them, they have no page
    private smallTiles(): SmallTile[] {
        const coffee = new SmallTile("caffeine", CAFFEINE_OFF, "Caffeine", () => caffeine.toggle());
        const syncCoffee = () => coffee.update(caffeine.on, caffeine.on ? "The screens stay awake" : "Keep the screens awake",
            caffeine.on ? CAFFEINE_ON : CAFFEINE_OFF);
        caffeine.onChange(syncCoffee);
        syncCoffee();

        const notifd = AstalNotifd.get_default();
        const quiet = new SmallTile("dnd", "\u{F009B}", "Quiet", () => notifd.set_dont_disturb(!notifd.get_dont_disturb()));
        const hour = new Gtk.GestureClick({ button: 3 });
        hour.connect("pressed", () => quietForAnHour());
        quiet.widget.add_controller(hour);
        const syncQuiet = () => {
            const on = notifd.get_dont_disturb(), until = quietUntil();
            quiet.update(on, !on ? "Do Not Disturb: off\nRight click: for an hour" : until ? `Do Not Disturb until ${until}` : "Do Not Disturb: on",
                undefined, on && until ? `Until ${until}` : "Quiet");
        };
        onQuietChanged(syncQuiet);
        notifd.connect("notify::dont-disturb", syncQuiet);
        syncQuiet();

        const night = new SmallTile("night", NIGHT_ICON, "Night light", () => setNightLight(!nightLightOn()));
        const syncNight = () => night.update(nightLightOn(), getSettings().nightAuto
            ? "A warmer screen, switched by the clock (Settings > Display)" : "A warmer screen");
        onNightLightChanged(syncNight);
        syncNight();

        const tiles = [coffee, quiet, night];

        const daemon = AstalPowerProfiles.get_default();
        const names = daemon.get_profiles().map(profile => profile.profile);
        if (names.length > 0) {
            const power = new SmallTile("power", PROFILES.balanced.icon, "Balanced", () => {
                const next = (names.indexOf(daemon.get_active_profile()) + 1) % names.length;
                daemon.set_active_profile(names[next]);
            });
            // lit while it isn't the normal one
            const syncPower = () => {
                const active = daemon.get_active_profile();
                const { name, icon } = PROFILES[active] ?? { name: active, icon: PROFILES.balanced.icon };
                power.update(active !== "balanced", `Power profile: ${name}\nClick for the next one`, icon, name);
            };
            daemon.connect("notify::active-profile", syncPower);
            syncPower();
            tiles.push(power);
        }

        const capture = new SmallTile("screenshot", "\u{F0E51}", "Screenshot", () => {
            this.popover!.popdown();
            // once the panel is gone, or it would be in the picture
            timeout(300, () => execAsync(["hyprctl", "eval", 'hl.plugin.hyprcapture.open("region")'])
                .catch(err => print("screenshot failed:", err)));
        });
        capture.update(false, "Pick an area of the screen");
        tiles.push(capture);

        const spectrum = new SmallTile("visualizer", "\u{F147D}", "Visualizer", () => updateSettings({ visualizer: !getSettings().visualizer }));
        const syncSpectrum = () => spectrum.update(getSettings().visualizer, "The sound's spectrum in the bar while something plays");
        onSettingsChanged((_settings, changed) => {
            if (changed.includes("visualizer")) syncSpectrum();
            if (changed.includes("nightAuto")) syncNight();
        });
        syncSpectrum();
        tiles.push(spectrum);

        const game = new SmallTile("game", GAME_ICON, "Game mode", () => setGameMode(!gameModeOn()));
        const syncGame = () => game.update(gameModeOn(), "Performance, no popups, screens stay awake" + (getSettings().gameAuto ? "\nStarts by itself with a Steam game" : ""));
        onGameModeChanged(syncGame);
        syncGame();
        tiles.push(game);

        const record = new SmallTile("record", RECORD_ICON, "Record", () => {
            this.popover!.popdown();
            timeout(300, () => toggleRecording());
        });
        const syncRecord = () => record.update(isRecording(), isRecording() ? "Stop recording" : "Record an area, a window or the screen", undefined, isRecording() ? "Stop" : "Record");
        onRecordingChanged(syncRecord);
        syncRecord();
        tiles.push(record);
        return tiles;
    }

    // what ends the session asks first, the same question as from the keyboard
    private powerPage(): Gtk.Box {
        const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        const row = (icon: string, text: string, run: () => void) => {
            const button = new Gtk.Button({ cssClasses: ["qs-row", "qs-click"] });
            const box = new Gtk.Box({ spacing: 12 });
            box.append(new IconLabel(icon, { cssClasses: ["qs-row-icon"], widthRequest: 20 }));
            box.append(new Gtk.Label({ label: text, xalign: 0, hexpand: true }));
            button.set_child(box);
            button.connect("clicked", () => {
                this.popover!.popdown();
                run();
            });
            page.append(button);
        };
        const command = (cmd: string) => () => {
            execAsync(["bash", "-c", cmd]).catch(err => print(cmd, "failed:", err));
        };
        row("\u{F033E}", "Lock", command(LOCK_CMD));
        row("\u{F04B2}", "Suspend", command("systemctl suspend"));
        row("\u{F0343}", "Log out…", () => confirmPower("logout"));
        row("\u{F0709}", "Restart…", () => confirmPower("reboot"));
        row("\u{F0425}", "Shut down…", () => confirmPower("shutdown"));
        return page;
    }

    private watchBattery(device: AstalBluetooth.Device) {
        device.connect("notify::battery-percentage", () => this.syncBluetooth());
    }

    private syncBluetooth() {
        const powered = bluetooth.get_is_powered();
        const connected = bluetooth.get_devices().filter(device => device.connected);
        let sub = "Off";
        if (powered) {
            const battery = connected.length === 1 ? batteryText(connected[0]) : "";
            sub = connected.length === 0 ? "Not connected" : connected.length === 1
                ? [battery, connected[0].alias].filter(Boolean).join(" · ") : `${connected.length} devices`;
        }
        this.btTile.update(!powered ? "off" : connected.length > 0 ? "on" : "half", sub);
        this.syncIsland();
    }

    private syncWifi() {
        const wifi = wifiDevice();
        let sub = "Unavailable";
        if (wifi) {
            sub = !wifi.get_enabled() ? "Off" : wifi.get_ssid() || "Not connected";
        }
        this.wifiTile.update(!wifi?.get_enabled() ? "off" : wifi.get_ssid() ? "on" : "half", sub);
        this.syncIsland();
    }

    // island: wifi, whether any VPN is up, bluetooth state, volume icon and level
    private syncIsland() {
        if (!this.speaker) {
            return;
        }
        let wifi = "";
        const device = wifiDevice();
        if (getSettings().tiles.includes("wifi") && device) {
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
        const vpns = activeVpns().filter(vpn => vpn.uuid === null || vpn.uuid !== this.vpnPage.connecting);
        this.islandVpn.set_label(vpns.length > 0 ? VPN_ON : VPN_OFF);
        this.islandVpn.set_tooltip_text(vpns.length > 0 ? `VPN: ${vpns.map(vpn => vpn.name).join(", ")}` : "No VPN");
        this.islandCaffeine.set_label(caffeine.on ? CAFFEINE_ON : CAFFEINE_OFF);
        this.islandCaffeine.set_tooltip_text(caffeine.on ? "Caffeine: the screens stay awake" : "Caffeine: off");
        for (const [icon, on] of [[this.islandCaffeine, caffeine.on], [this.islandVpn, vpns.length > 0]] as const) {
            toggleClass(icon, "qs-icon-on", on);
            toggleClass(icon, "qs-icon-off", !on);
        }
        const uses = currentUses();
        this.islandUse.set_visible(uses.length > 0);
        this.islandUse.set_tooltip_text(uses.map(use => `${use.what}: ${use.app}`).join("\n"));
        this.islandBt.set_label(bt);
        this.islandBt.set_visible(bt !== "");
        this.islandVolume.set_label(volumeIcon(volume, mute));
        this.islandPercent.set_label(islandPercent(volume));
    }
}

GObject.registerClass({ GTypeName: "QuickSettings" }, QuickSettings);
