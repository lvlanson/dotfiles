import Gio from "gi://Gio?version=2.0";
import { HueConfig, HueGroupResponse, HuePairResponse, HueRequestId, HueSetupResponse, HueZoneMap, HueZoneResponse, RestType } from "../model/hueModel";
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
        this.file = Gio.File.new_for_path("./config/hue.json");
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
        this.isIpKnown = key === "bridgeIp" ? true : false;
        this.isKeyKnown = key === "key" ? true : false;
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
        let address = this.buildAddress(HueRequestId.api);
        let message = this.createMessage("POST", address);
        message.connect("accept-certificate", (_message, certificate, _) => {
            this.configStore.update("certPam", certificate.certificatePem);
            this.configStore.write();
        })
        let hueResponse: Partial<HueSetupResponse> = { success: false };

        // 30 sec timer
        while (Date.now() - start < timeout && !this.stopSignal) {
            try {
                hueResponse = await this.pollKey(message);
                break;
            } catch (err) {
                message = this.createMessage("POST", `https://${this.configStore.config.bridgeIp}/api`);
                // wait interval long for next polling
                await sleep(interval);
            }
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
            throw new Error(response[0].error.description);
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
    private createMessage(type: RestType, address: string, body: Record<string, string | Object> = {}): Soup.Message {
        const message = Soup.Message.new(type, address);
        body.deviceType = this.deviceType;
        const bodyJson = JSON.stringify(body)
        message.set_request_body_from_bytes("application/json", new TextEncoder().encode(bodyJson));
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

    public async queryZones(): Promise<HueZoneMap> {
        // get zones
        const _res: Partial<HueZoneResponse> = await this.createAndSendMessage("GET", HueRequestId.zone);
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
            this.hueZones[_data.metadata.name] =
            {
                name: _data.metadata.name,
                archetype: _data.metadata.rtype,
                id: _data.id,
                id_v1: _data.id_v1,
                groupId: groupId,
                on: false,
                brightness: 0,
            };
            const groupInfo = await this.getZoneInformation(groupId);
            this.hueZones[_data.metadata.name].on = groupInfo.data[0].on.on;
            this.hueZones[_data.metadata.name].brightness = groupInfo.data[0].dimming.brightness;
        }
        return this.hueZones;
    }

    private async getZoneInformation(id: string): Promise<HueGroupResponse> {
        const _res: Partial<HueGroupResponse> = await this.createAndSendMessage("GET", HueRequestId.groupedLight, id);
        if (!("data" in _res)) {
            print(_res.errors);
            throw new Error(`zone ${id} returned an error`);
        }
        return _res as HueGroupResponse;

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
            if (this.configStore.config.certPam !== certificate.certificatePem) {
                throw new Error("Certificate Invalid");
            }
            return true;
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

    public async startEventStreamLoop(): Promise<void> {
        // if a stream already exists, return
        if (this.eventCancellable) {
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
                const message = this.createMessage("GET", address);
                message.get_request_headers().append(
                    "hue-application-key",
                    this.configStore.config.key!
                );
                message.get_request_headers().append(
                    "Accept",
                    "text/event-stream",
                );
                message.connect("accept-certificate", (_message, certificate, _) => {
                    if (this.configStore.config.certPam !== certificate.certificatePem) {
                        return (this.configStore.config.certPam === certificate.certificatePem);
                    }
                    return true;
                });
                const inputStream = await this.session.send_async(
                    message,
                    GLib.PRIORITY_DEFAULT,
                    cancellable,
                );
                const dataStream = new Gio.DataInputStream({
                    baseStream: inputStream,
                    closeBaseStream: true,
                });

                await this.readEventStream(dataStream, cancellable);
            } catch (err) {
                if (this.streamLoopActive) {
                    break;
                }
                console.error("Hue event stream disconnected", err);
                await sleep(1000);
            }
            finally {
                if (this.eventCancellable === cancellable) {
                    this.eventCancellable = null;
                }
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
        super.vfunc_dispose();
    }

    private async readEventStream(stream: Gio.DataInputStream, cancellable: Gio.Cancellable): Promise<void> {
        let dataLines: string[] = [];

        while (!cancellable.is_cancelled()) {
            const [line] = await stream.read_line_async(
                GLib.PRIORITY_DEFAULT,
                cancellable,
            ) as unknown as string;

            if (line == ": hi") {
                continue;
            }
            if (line === "") {
                if (dataLines.length > 0) {
                    const json = dataLines.join("\n");
                    dataLines = [];
                    this.handleStreamPayload(json);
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
        }
    }
}, HueService);
