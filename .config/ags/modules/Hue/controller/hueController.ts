import Gio from "gi://Gio?version=2.0";
import { HueConfig, HueGroupResponse, HuePairResponse, HueRequestId, HueSceneResponse, HueSetupResponse, HueZoneMap, HueZoneResponse, RestType } from "../model/hueModel";
import { sceneColors } from "../sceneColors";
import Soup from "gi://Soup?version=3.0";
import { execAsync } from "ags/process";
import { timeout } from "ags/time";
import GLib from "gi://GLib?version=2.0";
import GObject from "gnim/gobject";

// promisify Gio functions
Gio._promisify(Gio.File.prototype, "load_contents_async", "load_contents_finish");
Gio._promisify(Soup.Session.prototype, "send_async", "send_finish");
Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");
Gio._promisify(Gio.File.prototype, "replace_contents_async");

//helper function
export async function sleep(milliseconds: number): Promise<void> {
    return new Promise(resolve => { timeout(milliseconds, resolve) });
}
// manages hueconfig file and provides hue config
export class HueConfigStore extends GObject.Object {
    private file: Gio.File
    private _config: Partial<HueConfig>
    private isIpKnown: boolean = false
    private isKeyKnown: boolean = false

    constructor() {
        super();
        // bridge address and key are per machine and secret: kept out of the dotfiles
        this.file = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_state_dir(), "ags", "hue.json"]));
        this._config = {};
    }

    // reads the hue config file and stores it in _config
    public async read(): Promise<void> {
        try {
            let [contents, _] = await this.file.load_contents_async(null);
            let configString = new TextDecoder("utf-8").decode(contents);
            this._config = JSON.parse(configString);
            this.isIpKnown = !!this._config.bridgeIp;
            this.isKeyKnown = !!this._config.key;

            if (this.isIpKnown && this.isKeyKnown) {
                this.emit("stream-data-available");
            }
        } catch {
            this._config = {};
        }
    }

    // writes the current _config to the hue config file
    public async write(): Promise<void> {
        const configString = JSON.stringify(this._config);
        GLib.mkdir_with_parents(this.file.get_parent()!.get_path()!, 0o700);
        await this.file.replace_contents_async(
            new TextEncoder().encode(configString),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null);
    }

    // updates the _config
    public update(key: keyof HueConfig, value: any): void {
        this._config[key] = value;
        this.isIpKnown = !!this._config.bridgeIp;
        this.isKeyKnown = !!this._config.key;
        if (this.isIpKnown && this.isKeyKnown) {
            this.emit("stream-data-available");
        }
    }

    // returns the config
    public get config(): Partial<HueConfig> {
        return this._config;
    }

    public get ready(): boolean {
        return !!this.config.key;
    }

    public get needsPairing(): boolean {
        return !this.config.bridgeIp;
    }
}

export class HueService extends GObject.Object {
    private session: Soup.Session
    private configStore: HueConfigStore
    private stopSignal: boolean
    private requestCancelled: boolean
    private deviceType: string
    private hueZones: HueZoneMap
    private eventCancellable: Gio.Cancellable | null = null
    private streamLoopActive: boolean = false
    private networkChangedId: number = 0
    private sleepSignalId: number = 0
    private systemBus: Gio.DBusConnection | null = null

    constructor() {
        super();
        this.session = new Soup.Session();
        this.session.user_agent = "MyHueController/1.0";
        this.configStore = new HueConfigStore();
        this.configStore.connect("stream-data-available", _ => {
            this.startEventStreamLoop().catch(err => {
                print(err);
            });
        });
        this.stopSignal = false;
        this.requestCancelled = false;
        this.deviceType = "hyprlandshell";
        this.hueZones = {};
        this.watchConnectionChanges();
    }

    // after suspend or a network change the stream's TCP connection may be dead
    // without ever raising an error, so force a reconnect in those cases
    private watchConnectionChanges(): void {
        this.networkChangedId = Gio.NetworkMonitor.get_default().connect("network-changed", (_, available) => {
            if (available) {
                this.restartEventStream("network changed");
            }
        });

        try {
            this.systemBus = Gio.bus_get_sync(Gio.BusType.SYSTEM, null);
            this.sleepSignalId = this.systemBus.signal_subscribe(
                "org.freedesktop.login1",
                "org.freedesktop.login1.Manager",
                "PrepareForSleep",
                "/org/freedesktop/login1",
                null,
                Gio.DBusSignalFlags.NONE,
                (_conn, _sender, _path, _iface, _signal, params) => {
                    const [goingToSleep] = params.deepUnpack() as [boolean];
                    if (!goingToSleep) {
                        this.restartEventStream("resumed from suspend");
                    }
                },
            );
        } catch (err) {
            console.error("Could not watch logind for suspend/resume", err);
        }
    }

    // drops the current stream connection; the stream loop then reconnects and resyncs
    private restartEventStream(reason: string): void {
        if (!this.streamLoopActive || !this.eventCancellable) {
            return;
        }
        console.log(`Restarting Hue event stream: ${reason}`);
        this.eventCancellable.cancel();
    }

    // initializer for the HueConfigStore
    // requires async due to file reading
    public async init(): Promise<void> {
        await this.configStore.read();
    }

    // discover the hue bridge on the network
    public async discover(): Promise<void> {
        let res = await execAsync([
            "avahi-browse",
            "-rt",
            "_hue._tcp",
        ]);
        const index = res.indexOf("address");
        if (index === -1) {
            return Promise.reject("Avahi service failed to find hue-bridge. Possibly avahi-service is not running.");
        }
        const start = index + "address".length + 4;
        let out = res.slice(start);
        const end = out.indexOf("]");
        const ip = out.slice(0, end);
        try {
            this.configStore.update("bridgeIp", ip);
            await this.configStore.write();
        } catch (error) {
            const err = error as Error
            return Promise.reject(err.message);
        }
        return Promise.resolve();
    }

    // pair with the hue-bridge
    public async pair() {
        const timeout = 30_000;
        const interval = 500;
        const start = Date.now();
        const address = this.buildAddress(HueRequestId.api);
        // the bridge uses a self-signed certificate: trust it on first use and pin it,
        // every retry message needs the handler, otherwise the TLS handshake fails
        const createPairMessage = () => {
            // all lower case, the bridge rejects "deviceType"
            const message = this.createMessage("POST", address, { devicetype: this.deviceType });
            message.connect("accept-certificate", (_message, certificate, _) => {
                if (this.configStore.config.certPam !== certificate.certificatePem) {
                    this.configStore.update("certPam", certificate.certificatePem);
                    this.configStore.write();
                }
                return true;
            });
            return message;
        };
        let message = createPairMessage();
        let hueResponse: Partial<HueSetupResponse> = { success: false };

        // 30 sec timer
        while (Date.now() - start < timeout && !this.stopSignal) {
            try {
                hueResponse = await this.pollKey(message);
                break;
            } catch (err) {
                hueResponse = { success: false, message: (err as Error).message };
                message = createPairMessage();
                // wait interval long for next polling
                await sleep(interval);
            }
        }
        if (this.stopSignal) {
            hueResponse = { success: false, message: "Pairing aborted" };
        }
        this.requestCancelled = true;

        if (hueResponse.success) {
            this.configStore.update("key", hueResponse.message);
            await this.configStore.write();
        } else {
            throw new Error(hueResponse.message);
        }
    }

    // querying for the key, huebridge press required
    private async pollKey(message: Soup.Message): Promise<HueSetupResponse> {
        let response: Array<HuePairResponse> = await this.sendMessage(message);
        if ("error" in response[0]) {
            const { type, description } = response[0].error;
            // 101: button not pressed yet, try again. Anything else won't change by waiting
            if (Number(type) === 101) {
                throw new Error(description);
            }
            return { success: false, message: description };
        }
        return { success: true, message: response[0].success.username };
    }

    // sending a message to the bridge
    private async sendMessage(message: Soup.Message): Promise<any> {
        return new Promise((resolve, reject) => {
            this.session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (_, result) => {
                try {
                    const bytes = this.session.send_and_read_finish(result);
                    const res = new TextDecoder().decode(bytes.toArray());
                    resolve(JSON.parse(res));
                }
                catch (error) {
                    reject(error)
                }
            });
        });
    }

    // creating a message for sending to the bridge
    private createMessage(type: RestType, address: string, body: Record<string, string | Object> | null = null): Soup.Message {
        const message = Soup.Message.new(type, address);
        if (body) {
            message.set_request_body_from_bytes("application/json", new TextEncoder().encode(JSON.stringify(body)));
        }
        return message;
    }

    // building the address for the message to be sent
    private buildAddress(requestId: HueRequestId, id: string | number | null = null): string {
        let address = `https://${this.configStore.config.bridgeIp}`;
        if (requestId === HueRequestId.api) {
            return `${address}/api`;
        }
        if (requestId === HueRequestId.stream) {
            return `${address}/eventstream/clip/v2`;
        }
        address += `/clip/v2/resource/${requestId}`; //http://{IP}/clip/v2/resource/{HueRequestId}
        if (id !== null) {
            address += `/${id}`;
        }
        return address;
    }

    // cancelling pairing
    public async cancelRequest(): Promise<void> {
        this.stopSignal = true;
        while (!this.requestCancelled) {
            await sleep(500);
        }
        this.requestCancelled = false;
        this.stopSignal = false;
    }

    public get config(): Partial<HueConfig> {
        return this.configStore.config;
    }

    public get ready(): boolean {
        return this.configStore.ready;
    }

    public get needsPairing(): boolean {
        return this.configStore.needsPairing;
    }

    // the rooms, then the zones
    public async queryZones(): Promise<HueZoneMap> {
        await this.queryGroups(HueRequestId.room);
        await this.queryGroups(HueRequestId.zone);
        return this.hueZones;
    }

    private async queryGroups(kind: HueRequestId.room | HueRequestId.zone): Promise<void> {
        const _res: Partial<HueZoneResponse> = await this.createAndSendMessage("GET", kind);
        if (!("data" in _res)) {
            print(_res.errors);
            throw new Error("Response not containing data");
        }
        const res = _res as HueZoneResponse;
        for (const _data of res.data) {
            let groupId = "";
            _data.services.forEach(service => {
                if (service.rtype === "grouped_light") {
                    groupId = service.rid;
                }
            })
            // a room without lights
            if (groupId === "") {
                continue;
            }
            // the zones are keyed by name, a zone can be called like a room
            let name = _data.metadata.name;
            if (this.hueZones[name] && this.hueZones[name].id !== _data.id) {
                name = `${name} (${kind})`;
            }
            this.hueZones[name] =
            {
                name: name,
                archetype: _data.metadata.rtype,
                id: _data.id,
                id_v1: _data.id_v1,
                groupId: groupId,
                on: false,
                brightness: 0,
                scenes: [],
                isRoom: kind === HueRequestId.room,
            };
            const groupInfo = await this.getZoneInformation(groupId);
            this.hueZones[name].on = groupInfo.data[0].on.on;
            this.hueZones[name].brightness = groupInfo.data[0].dimming?.brightness ?? 0;
        }
    }

    private async getZoneInformation(id: string): Promise<HueGroupResponse> {
        const _res: Partial<HueGroupResponse> = await this.createAndSendMessage("GET", HueRequestId.groupedLight, id);
        if (!("data" in _res)) {
            print(_res.errors);
            throw new Error(`zone ${id} returned an error`);
        }
        return _res as HueGroupResponse;

    }

    // fetches the scenes of all zones, "scenes-update" tells which zones have new ones
    public async syncScenes(): Promise<void> {
        const zones = Object.values(this.hueZones);
        if (zones.length === 0) {
            return;
        }
        const _res: Partial<HueSceneResponse> = await this.createAndSendMessage("GET", HueRequestId.scene);
        if (!_res.data) {
            throw new Error("Error during querying scenes");
        }
        for (const zone of zones) {
            zone.scenes = _res.data
                .filter(scene => scene.group.rid === zone.id)
                .map(scene => ({
                    id: scene.id,
                    name: scene.metadata.name,
                    active: (scene.status?.active ?? "inactive") !== "inactive",
                    colors: sceneColors(scene),
                }))
                .sort((a, b) => a.name.localeCompare(b.name));
            this.emit("scenes-update", zone.name);
        }
    }

    // switches a zone to one of its scenes, the bridge also turns its lights on.
    // The event stream reports the new active scene
    public async recallScene(sceneId: string) {
        const body = { recall: { action: "active" } };
        const res = await this.createAndSendMessage("PUT", HueRequestId.scene, sceneId, body);
        if (!res.data?.length) {
            throw new Error(res.errors?.[0]?.description ?? "The bridge did not activate the scene");
        }
    }

    public async setPower(on: boolean, id: string) {
        const body = { on: { on: on } };
        const groupId = this.hueZones[id].groupId
        const res = await this.createAndSendMessage("PUT", HueRequestId.groupedLight, groupId, body);
        if (!("data" in res)) {
            throw new Error(`something went wrong turning on ${id}`);
        }
    }

    public async setBrightness(level: number, id: string) {
        const body = { dimming: { brightness: level } };
        const groupId = this.hueZones[id].groupId
        const res = await this.createAndSendMessage("PUT", HueRequestId.groupedLight, groupId, body);
        if (!("data" in res)) {
            throw new Error(`something went wrong turning on ${id}`);
        }
    }

    private async createAndSendMessage(
        mode: RestType,
        requestId: HueRequestId,
        id: string | null = null,
        body: Record<string, string | Object> | null = null
    ) {
        const address = this.buildAddress(requestId, id);
        let message: Soup.Message | null = null;
        if (body) {
            message = this.createMessage(mode, address, body);
        } else {
            message = this.createMessage(mode, address);
        }
        message.get_request_headers().append(
            "hue-application-key",
            this.configStore.config.key!
        );
        message.connect("accept-certificate", (_message, certificate, _) => {
            return this.configStore.config.certPam === certificate.certificatePem;
        });
        return this.sendMessage(message);
    }

    public get zones(): HueZoneMap {
        return this.hueZones;
    }

    public async getBrightness(zone: string): Promise<number> {
        const groupId = this.hueZones[zone].groupId
        const _res: Partial<HueGroupResponse> = await this.createAndSendMessage("GET", HueRequestId.groupedLight, groupId);
        if (!("data" in _res)) {
            throw new Error("Error during querying Brightness");
        }
        const res = _res as HueGroupResponse;
        const brightness = res.data[0].dimming.brightness;
        this.hueZones[zone].brightness = brightness;
        return brightness;
    }

    // re-fetches all grouped lights and emits updates for zones whose state changed,
    // so events missed while the stream was down don't leave the UI stale
    private async syncZoneStates(): Promise<void> {
        if (Object.keys(this.hueZones).length === 0) {
            return;
        }
        const _res: Partial<HueGroupResponse> = await this.createAndSendMessage("GET", HueRequestId.groupedLight);
        if (!("data" in _res)) {
            throw new Error("Error during syncing zone states");
        }
        for (const group of (_res as HueGroupResponse).data) {
            const zoneName = this.findZoneName(group.owner.rid);
            if (zoneName === null) {
                continue;
            }
            const zone = this.hueZones[zoneName];
            if (group.dimming && group.dimming.brightness !== zone.brightness) {
                zone.brightness = group.dimming.brightness;
                this.emit("brightness-update", zone.brightness, zoneName);
            }
            if (group.on.on !== zone.on) {
                zone.on = group.on.on;
                this.emit("on-update", zone.on, zoneName);
            }
        }
    }

    public async startEventStreamLoop(): Promise<void> {
        // if a stream loop is already running, return
        if (this.streamLoopActive) {
            return;
        }

        if (!this.configStore.config.bridgeIp || !this.configStore.config.key) {
            throw new Error(`Bridge Configuration Faulty with\nBridge-ip: ${this.configStore.config.bridgeIp}\nHue-key: ${this.configStore.config.key}`)
        }
        this.streamLoopActive = true;
        while (this.streamLoopActive) {
            const cancellable = new Gio.Cancellable();
            this.eventCancellable = cancellable;
            try {
                const address = this.buildAddress(HueRequestId.stream);
                const message = Soup.Message.new("GET", address);
                message.get_request_headers().append(
                    "hue-application-key",
                    this.configStore.config.key!
                );
                message.get_request_headers().append(
                    "Accept",
                    "text/event-stream",
                );
                message.connect("accept-certificate", (_message, certificate, _) => {
                    return this.configStore.config.certPam === certificate.certificatePem;
                });
                const inputStream = await this.session.send_async(
                    message,
                    GLib.PRIORITY_DEFAULT,
                    cancellable,
                );
                if (message.get_status() !== Soup.Status.OK) {
                    throw new Error(`Hue event stream returned HTTP ${message.get_status()}`);
                }
                const dataStream = new Gio.DataInputStream({
                    baseStream: inputStream,
                    closeBaseStream: true,
                });

                // catch up on changes made while the stream was down
                this.syncZoneStates().catch(err => console.error("Hue state sync failed", err));
                this.syncScenes().catch(err => console.error("Hue scene sync failed", err));

                await this.readEventStream(dataStream, cancellable);
                console.log("Hue event stream closed by bridge, reconnecting");
            } catch (err) {
                if (!this.streamLoopActive) {
                    break;
                }
                console.error("Hue event stream disconnected", err);
            }
            finally {
                if (this.eventCancellable === cancellable) {
                    this.eventCancellable = null;
                }
            }
            if (this.streamLoopActive) {
                await sleep(1000);
            }
        }
    }

    public closeEventStream() {
        this.streamLoopActive = false;
        this.eventCancellable?.cancel();
        this.eventCancellable = null;
    }

    vfunc_dispose(): void {
        this.closeEventStream();
        if (this.networkChangedId) {
            Gio.NetworkMonitor.get_default().disconnect(this.networkChangedId);
            this.networkChangedId = 0;
        }
        if (this.systemBus && this.sleepSignalId) {
            this.systemBus.signal_unsubscribe(this.sleepSignalId);
            this.sleepSignalId = 0;
        }
        super.vfunc_dispose();
    }

    private async readEventStream(stream: Gio.DataInputStream, cancellable: Gio.Cancellable): Promise<void> {
        let dataLines: string[] = [];

        while (!cancellable.is_cancelled()) {
            const [line] = await stream.read_line_async(
                GLib.PRIORITY_DEFAULT,
                cancellable,
            ) as unknown as [string | null, number];

            // null means EOF: the bridge closed the stream
            if (line === null) {
                return;
            }
            if (line == ": hi") {
                continue;
            }
            if (line === "") {
                if (dataLines.length > 0) {
                    const json = dataLines.join("\n");
                    dataLines = [];
                    try {
                        this.handleStreamPayload(json);
                    } catch (err) {
                        console.error("Failed to handle Hue stream payload", err);
                    }
                }
                continue;
            }

            if (line.startsWith("data")) {
                dataLines.push(line.slice(5).trimStart());
            }
        }
    }

    private handleStreamPayload(payload: string): void {
        for (const entry of JSON.parse(payload)) {
            if ("data" in entry && Array.isArray(entry["data"])) {
                for (const dataEntry of entry["data"]) {
                    if (dataEntry["type"] === HueRequestId.scene && dataEntry["status"]?.["active"]) {
                        this.setSceneActive(dataEntry["id"], dataEntry["status"]["active"] !== "inactive");
                        continue;
                    }
                    if ("type" in dataEntry && dataEntry["type"] === HueRequestId.groupedLight) {
                        const zoneId = dataEntry["owner"]["rid"];
                        const zoneName = this.findZoneName(zoneId);

                        if (zoneName === null) {
                            continue;
                        }

                        const zone = this.hueZones[zoneName];
                        if ("dimming" in dataEntry && dataEntry["dimming"]["brightness"] !== zone.brightness) {
                            zone.brightness = dataEntry["dimming"]["brightness"];
                            this.emit("brightness-update", zone.brightness, zoneName);
                        }

                        if ("on" in dataEntry && dataEntry["on"]["on"] !== zone.on) {
                            zone.on = dataEntry["on"]["on"];
                            this.emit("on-update", zone.on, zoneName);
                        }
                    }
                }
            }
        }
    }

    private setSceneActive(sceneId: string, active: boolean): void {
        for (const zone of Object.values(this.hueZones)) {
            const scene = zone.scenes.find(scene => scene.id === sceneId);
            if (scene && scene.active !== active) {
                scene.active = active;
                this.emit("scenes-update", zone.name);
            }
        }
    }

    private findZoneName(rid: string): string | null {
        for (let zone of Object.values(this.hueZones)) {
            if (rid === zone.id) {
                return zone.name;
            }
        }
        return null
    }
}

GObject.registerClass({
    GTypeName: "HueConfigStoreClass",
    Signals: {
        "stream-data-available": {}
    }
}, HueConfigStore);

GObject.registerClass({
    GTypeName: "HueServiceClass",
    Signals: {
        "brightness-update": {
            param_types: [GObject.TYPE_INT, GObject.TYPE_STRING],
        },
        "on-update": {
            param_types: [GObject.TYPE_BOOLEAN, GObject.TYPE_STRING],
        },
        "scenes-update": {
            param_types: [GObject.TYPE_STRING],
        }
    }
}, HueService);
