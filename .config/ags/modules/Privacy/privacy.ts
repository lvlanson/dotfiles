// Who is using the microphone, the camera or the screen right now, from the
// streams PipeWire knows. The bar shows a dot while anyone does (QuickSettings).
import AstalWp from "gi://AstalWp";

const wp = AstalWp.get_default()!;
const audio = wp.get_audio()!;
const video = wp.get_video()!;

export interface Use { what: "Microphone" | "Camera" | "Screen", app: string }

function appOf(stream: AstalWp.Node): string {
    return stream.get_pw_property("application.name") || stream.description || stream.name || "An app";
}

// level meters and effects listen all the time, that is no recording
const IGNORED = /cava|easyeffects|pavucontrol|ags|gjs/i;

export function currentUses(): Use[] {
    const uses: Use[] = [];
    const add = (what: Use["what"], app: string) => {
        if (!IGNORED.test(app) && !uses.some(use => use.what === what && use.app === app)) uses.push({ what, app });
    };
    for (const stream of audio.get_recorders() ?? []) {
        // recording what the speakers play isn't the microphone
        if (stream.get_pw_property("stream.capture.sink") === "true" || stream.get_pw_property("stream.monitor") === "true") continue;
        add("Microphone", appOf(stream));
    }
    for (const stream of video.get_recorders() ?? []) {
        const target = `${stream.get_pw_property("target.object") ?? ""} ${stream.get_pw_property("node.name") ?? ""} ${stream.get_pw_property("media.name") ?? ""}`;
        add(/v4l2|camera|webcam|libcamera/i.test(target) ? "Camera" : "Screen", appOf(stream));
    }
    return uses;
}

export function watchUses(callback: () => void) {
    for (const source of [audio, video]) {
        for (const signal of ["recorder-added", "recorder-removed"]) source.connect(signal as any, () => callback());
    }
}
