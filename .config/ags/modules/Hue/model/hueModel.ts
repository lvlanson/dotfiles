export interface HueBaseRequest {
    deviceType: string;
}

export interface HueZoneRequest extends HueBaseRequest {
    type: string;
}

export interface HueConfig {
    bridgeIp: string;
    key: string;
    certPam: string;
}

export interface HueSetupResponse {
    success: boolean;
    message: string;
}

export interface HuePairSuccess {
    success: {
        username: string;
    };
}

export interface HuePairError {
    error: {
        type: string;
        address: string;
        description: string;
    }
}

export interface HueZone {
    name: string;
    archetype: string;
    id: string;
    id_v1: string;
    groupId: string;
    on: boolean;
    brightness: number;
    scenes: HueScene[];
    // rooms are listed next to the zones, but overlap with them
    isRoom: boolean;
}

// a preset of a zone
export interface HueScene {
    id: string;
    name: string;
    active: boolean;
    // CSS colors
    colors: string[];
}

// a color as the bridge describes it: CIE xy, a white in mirek, or a gradient
export interface HueColorSource {
    color?: { xy: { x: number; y: number } };
    color_temperature?: { mirek: number | null };
    gradient?: { points: Array<{ color: { xy: { x: number; y: number } } }> };
}

export interface HueSceneResponse {
    errors: Array<{ description: string }>;
    data: Array<{
        id: string;
        metadata: {
            name: string;
        };
        // the zone or room the scene belongs to
        group: {
            rid: string;
            rtype: string;
        };
        status?: HueSceneStatus;
        palette?: {
            color?: HueColorSource[];
            color_temperature?: HueColorSource[];
        };
        actions?: Array<{ action: HueColorSource }>;
    }>;
}

export interface HueSceneStatus {
    active: "inactive" | "static" | "dynamic_palette";
}

export interface HueZoneResponse {
    errors: Array<string>;
    data: Array<{
        id: string;
        id_v1: string;
        children: Array<{
            rid: string;
            rtype: string;
        }>;
        services: Array<{
            rid: string;
            rtype: string;
        }>;
        metadata: {
            name: string;
            rtype: string;
        };
        type: string;
    }>;
}

export interface HueGroupResponse {
    errors: {
        description: string;
        error_code: string;
    };
    data: Array<{
        id: string;
        id_v1: string;
        owner: {
            rid: string;
            rtype: string;
        };
        on: {
            on: boolean;
        };
        dimming: {
            brightness: number;
        };
    }>;
}
export type HueZoneMap = Record<string, HueZone>;
export type HuePairResponse = HuePairSuccess | HuePairError;
export type HueQueryResponse = HueGroupResponse | HueZoneResponse;

// API https://developers.meethue.com/develop/hue-api-v2/api-reference/
export enum HueRequestId {
    lights = "lights",
    groups = "groups",
    room = "room",
    zone = "zone",
    groupedLight = "grouped_light",
    scene = "scene",
    api = "api",
    stream = "stream",
};

export type RestType = "PUT" | "GET" | "POST" | "DELETE";

