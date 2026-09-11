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
    api = "api",
    stream = "stream",
};

export type RestType = "PUT" | "GET" | "POST" | "DELETE";

