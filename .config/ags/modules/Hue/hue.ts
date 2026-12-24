import Gio from "gi://Gio?version=2.0";
import GObject from "gi://GObject?version=2.0";
import Gtk from "gi://Gtk?version=4.0";
import { HueService, sleep } from "./controller/hueController";
import { timeout, Timer } from "ags/time";

Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Gio.File.prototype, "replace_contents_async");

const hueServiceStates = {
    pairing: "pairing",
    discover: "discover",
    light: "light",
}

// the hue menu: bridge discovery, pairing and one control per zone,
// used as the Lights page of the quick settings panel (or in the Hue island below)
export class HueMenu extends Gtk.Box {
    private errorLabel: Gtk.Label
    private countDownLabel: Gtk.Label
    private hueService: HueService
    private discoverMenu: Gtk.Box
    private lightMenu: Gtk.Box
    private pairingMenu: Gtk.Box
    private menuStack: Gtk.Stack
    private pairingInactive: boolean = false
    private updatingWidgets: boolean = false
    private zoneControls: Record<string, HueZoneControl> = {}
    // the zones togglePower() switched off, it switches the same ones on again
    private lastOn: string[] = []
    private switching: boolean = false

    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
                    });

        // setup menu widgets
        const boxOptions = {
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 10,
        }
        this.menuStack = new Gtk.Stack({
            vhomogeneous: false,
            hhomogeneous: false,
            interpolateSize: true,
        });
        this.errorLabel = new Gtk.Label({ wrap: true, cssClasses: ["hue-error"] });
        this.discoverMenu = new Gtk.Box(boxOptions);
        this.lightMenu = new Gtk.Box(boxOptions);
        this.pairingMenu = new Gtk.Box(boxOptions);
        this.countDownLabel = new Gtk.Label();

        // fill menu
        this.menuStack.add_named(this.discoverMenu, hueServiceStates.discover);
        this.menuStack.add_named(this.lightMenu, hueServiceStates.light);
        this.menuStack.add_named(this.pairingMenu, hueServiceStates.pairing);
        this.append(this.menuStack);

        // build menus
        this.buildDiscoveryMenu();
        this.buildPairingMenu();

        // setup hueService
        this.hueService = new HueService();
        this.hueService.init().then(_ => {
            this.buildLightMenu();
            this.refresh();
        }).catch(err => {
            const error = err as Error;
            this.showError("huerservice init", error);
        });

        // setup hueService events received from stream
        this.hueService.connect("brightness-update", (_, val, zoneName) => {
            // events can arrive before the light menu is built
            this.zoneControls[zoneName]?.setBrightnessSlider(val);
        });
        this.hueService.connect("on-update", async (_, on, zoneName) => {
            this.emitSummary();
            const zoneControl = this.zoneControls[zoneName];
            if (!zoneControl) {
                return;
            }
            // only guard the synchronous toggle update, never across an await,
            // otherwise a failed request leaves the flag stuck and blocks all user input
            this.updatingWidgets = true;
            try {
                zoneControl.setOnToggle(on);
            } finally {
                this.updatingWidgets = false;
            }
            zoneControl.sliderActive(on);
            try {
                const brightness = Number.parseInt((await this.hueService.getBrightness(zoneName)).toFixed(0));
                zoneControl.setBrightnessSlider(brightness);
            } catch (err) {
                this.showError("Brightness update", err as Error);
            }
        })
    }

    // shows the zones once paired, the discovery otherwise
    public refresh() {
        if (this.hueService.ready) {
            this.menuStack.set_visible_child_name(hueServiceStates.light);
        } else {
            this.menuStack.set_visible_child_name(hueServiceStates.discover);
        }
    }

    // all lights off while any zone is on, otherwise the zones that were on
    // before (or all of them) on again; the bridge's events update the widgets.
    // false: no bridge is paired
    public togglePower(): boolean {
        if (!this.hueService.ready) return false;
        if (this.switching) return true;
        const zones = Object.values(this.hueService.zones);
        const lit = zones.filter(zone => zone.on).map(zone => zone.name);
        const on = lit.length === 0;
        let targets = lit;
        if (on) {
            const last = zones.map(zone => zone.name).filter(name => this.lastOn.includes(name));
            targets = last.length > 0 ? last : zones.map(zone => zone.name);
        } else {
            this.lastOn = lit;
        }
        this.switchZones(targets, on);
        return true;
    }

    private async switchZones(names: string[], on: boolean) {
        this.switching = true;
        try {
            for (const name of names) await this.hueService.setPower(on, name);
        } catch (err) {
            this.showError("Switching the lights", err as Error);
        } finally {
            this.switching = false;
        }
    }

    // tells listeners how many zones are on: "summary" (on, total), total -1 = not paired
    private emitSummary() {
        if (!this.hueService.ready) {
            this.emit("summary", 0, -1);
            return;
        }
        const zones = Object.values(this.hueService.zones);
        this.emit("summary", zones.filter(zone => zone.on).length, zones.length);
    }

    // disoveryMenu for discovering hue-bridge IP
    private buildDiscoveryMenu() {
        let discoverLabel = new Gtk.Label({ label: "No Hue bridge paired" });
        let discoverBtn = new Gtk.Button({ label: "Search for bridge", cssClasses: ["qs-pill"] });
        discoverBtn.connect("clicked", async () => this.discover(discoverBtn));

        this.discoverMenu.append(discoverLabel);
        this.discoverMenu.append(discoverBtn);
    }

    private buildLightMenu() {
        // the menu is rebuilt after re-pairing, so drop any old controls first
        let child = this.lightMenu.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.lightMenu.remove(child);
            child = next;
        }
        this.zoneControls = {};

        this.hueService.queryZones().then((_zones) => {
            Object.keys(_zones).forEach((zone) => {
                const zoneControl = new HueZoneControl(
                    zone,
                    _zones[zone].on,
                    _zones[zone].brightness
                );
                this.zoneControls[zone] = zoneControl;

                // Toggle Eventhandler
                zoneControl.connect("toggled", async (_, on, id) => {
                    if (!this.updatingWidgets) {
                        try {
                            await this.hueService.setPower(on, id);
                            zoneControl.sliderActive(on);
                        } catch (err) {
                            this.showError("ZoneControl Brightness", err as Error);
                        }
                    }
                });
                zoneControl.connect("value-changed", async (_, value, id) => {
                    // setup a delay of brightnessTimeout * 100ms before sending to bridge
                    if (!this.updatingWidgets) {
                        try {
                            await this.hueService.setBrightness(value, id);
                        } catch (err) {
                            this.showError("Slider", err as Error);
                        }
                    }
                });
                this.lightMenu.append(zoneControl);
            });
            this.emitSummary();
        }).catch((err) => {
            this.showError("Requesting Zones", err);
            return;
        });

    }

    // build the Pairing menu 
    private buildPairingMenu() {
        this.countDownLabel.set_label("30 Sec");
        const label = new Gtk.Label({ label: "Press Hue Bridge Button" });
        const abortButton = new Gtk.Button({ label: "Abort", cssClasses: ["qs-pill"] });
        abortButton.connect("clicked", () => {
            this.hueService.cancelRequest();
            this.pairingInactive = true;
            this.menuStack.set_visible_child_name(hueServiceStates.discover);
        });
        this.pairingMenu.append(label);
        this.pairingMenu.append(this.countDownLabel);
        this.pairingMenu.append(abortButton);
    }

    // show error message in the menu
    private showError(source: string, error: Error) {
        const label = `At ${source} an error occured:\n${error.message}`;
        print(error.stack)
        this.errorLabel.set_label(label);
        if (!this.errorLabel.get_parent()) {
            this.append(this.errorLabel);
        }
        this.errorLabel.set_visible(true);
    }

    // remove error message from the menu
    private clearError() {
        this.errorLabel.set_visible(false);
    }

    // discover the hue bridge
    private async discover(discoverBtn: Gtk.Button) {
        this.clearError();
        try {
            discoverBtn.set_sensitive(false);
            await this.hueService.discover();
            const countDownTask = this.countdown();
            const pairingTask = this.pair();
            this.menuStack.set_visible_child_name(hueServiceStates.pairing);
            await Promise.all([countDownTask, pairingTask]);
            this.clearError();
            this.buildLightMenu();
        } catch (err) {
            const error = err as Error
            this.showError("discovery", error);
        } finally {
            discoverBtn.set_sensitive(true);
            this.refresh();
            this.pairingInactive = false;
        }
    }

    // pair with the hue bridge
    private async pair() {
        await this.hueService.pair();
        this.pairingInactive = true;
    }

    // display the countdown from huebridge, 30sec to pair
    private async countdown() {
        for (let i = 0; i < 30; i++) {
            if (this.pairingInactive) {
                break;
            }
            this.countDownLabel.set_label(`${30 - i} Seconds`);
            await sleep(1000);
        }
        this.pairingInactive = false;
        this.countDownLabel.set_label("30 Seconds");
    }

}

class HueZoneControl extends Gtk.Box {
    private zoneId: string
    private label: Gtk.Label
    private toggle: Gtk.Switch
    private slider: Gtk.Scale
    private sliderLabelBox: Gtk.Box
    private updatingBrightness: boolean = false
    private brightnessTimer?: Timer

    constructor(zoneId: string, on: boolean, brightness: number) {
        super({
            orientation: Gtk.Orientation.VERTICAL
        });
        this.zoneId = zoneId;
        this.label = new Gtk.Label({
            label: zoneId,
            halign: Gtk.Align.START,
            xalign: 0,
            hexpand: true,
        });
        this.toggle = new Gtk.Switch({
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            cssClasses: ["qs-switch"],
            active: on,
        });
        this.slider = Gtk.Scale.new_with_range(
            Gtk.Orientation.HORIZONTAL,
            0,
            100,
            1
        );
        this.slider.set_hexpand(true);
        this.slider.set_value(brightness);
        this.slider.add_css_class("qs-scale");

        this.toggle.connect("state-set", (_, state) => {
            this.emit("toggled", state, zoneId);
        });

        this.slider.connect("value-changed", widget => {
            if (this.updatingBrightness) {
                return;
            }

            this.brightnessTimer?.cancel();
            const value = widget.get_value();

            this.brightnessTimer = timeout(300, () => {
                this.brightnessTimer = undefined;
                this.emit(
                    "value-changed",
                    value,
                    this.zoneId
                )
            });
        });

        this.sliderLabelBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            halign: Gtk.Align.FILL,
        });
        this.sliderLabelBox.append(this.label);
        this.sliderLabelBox.append(this.toggle);
        this.append(this.sliderLabelBox);
        this.append(this.slider);
    }

    public get zone(): string {
        return this.zoneId;
    }

    public setBrightnessSlider(value: number) {
        this.updatingBrightness = true;
        try {
            this.slider.set_value(value);
        } finally {
            this.updatingBrightness = false;
        }
    }

    public setOnToggle(on: boolean) {
        this.toggle.set_active(on);
    }

    public sliderActive(state: boolean) {
        this.slider.set_sensitive(state);
    }
}

GObject.registerClass({
    GTypeName: "HueMenuClass",
    Signals: {
        "summary": {
            param_types: [GObject.TYPE_INT, GObject.TYPE_INT],
        },
    },
}, HueMenu);

GObject.registerClass({
    GTypeName: "HueZoneControlClass",
    Signals: {
        "toggled": {
            param_types: [
                GObject.TYPE_BOOLEAN,
                GObject.TYPE_STRING,
            ]
        },
        "value-changed": {
            param_types: [
                GObject.TYPE_INT,
                GObject.TYPE_STRING,
            ]
        },
    }
}, HueZoneControl)
