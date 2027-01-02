// Game mode: full power, no popups and the screens stay awake while a game
// runs; afterwards everything is as before. It starts by itself with a Steam
// game (settings window: Power and idle) or with its tile. What you change by
// hand while it is on stays the way you set it.
import AstalHyprland from "gi://AstalHyprland";
import AstalNotifd from "gi://AstalNotifd?version=0.1";
import AstalPowerProfiles from "gi://AstalPowerProfiles";
import { caffeine } from "../Caffeine/caffeine";
import { getSettings, onSettingsChanged } from "../Settings/store";

export const GAME_ICON = "\u{F0297}";
// the same as in hypr/modules/games.lua
const GAME_CLASS = /^steam_app_\d+$/;
const FAST = "performance";

let on = false;
// what it switched, to be undone afterwards
let undo: Array<() => void> = [];
// a game is open; switching the mode off by hand lasts until the next one
let playing = false;
const listeners: Array<() => void> = [];

export function gameModeOn(): boolean {
    return on;
}

export function onGameModeChanged(listener: () => void) {
    listeners.push(listener);
}

export function setGameMode(state: boolean) {
    if (state === on) return;
    on = state;
    if (on) {
        const daemon = AstalPowerProfiles.get_default();
        const profile = daemon.get_active_profile();
        if (profile !== FAST && daemon.get_profiles().some(other => other.profile === FAST)) {
            daemon.set_active_profile(FAST);
            undo.push(() => {
                // right after switching it still reports the old one
                if ([FAST, profile].includes(daemon.get_active_profile())) daemon.set_active_profile(profile);
            });
        }
        const notifd = AstalNotifd.get_default();
        if (!notifd.get_dont_disturb()) {
            notifd.set_dont_disturb(true);
            undo.push(() => notifd.set_dont_disturb(false));
        }
        if (!caffeine.on) {
            caffeine.set(true);
            undo.push(() => caffeine.set(false));
        }
    } else {
        for (const step of undo) step();
        undo = [];
    }
    for (const listener of listeners) listener();
}

export function startGameMode() {
    const hypr = AstalHyprland.get_default();
    const check = () => {
        const now = hypr.get_clients().some(client => GAME_CLASS.test(client.get_class() ?? ""));
        if (now === playing) return;
        playing = now;
        if (!playing) setGameMode(false);
        else if (getSettings().gameAuto) setGameMode(true);
    };
    hypr.connect("client-added", check);
    hypr.connect("client-removed", check);
    onSettingsChanged((settings, changed) => {
        if (changed.includes("gameAuto") && playing) setGameMode(settings.gameAuto);
    });
    check();
}
