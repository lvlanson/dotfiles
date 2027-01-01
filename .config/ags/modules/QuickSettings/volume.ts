// how a volume is shown: speaker icon and percent
export const VOLUME_ICONS = ["󰝟", "󰕿", "󰖀", "󰕾"];

export function volumeIcon(volume: number, mute: boolean): string {
    if (mute) return "󰝟";
    if (volume < 0.34) return "󰕿";
    if (volume < 0.67) return "󰖀";
    return "󰕾";
}

export function percent(value: number): string {
    return `${Math.round(value * 100)}%`;
}
