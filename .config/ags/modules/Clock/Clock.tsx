import Gtk from "gi://Gtk?version=4.0"
import GLib from "gi://GLib?version=2.0"
import { createPoll } from "ags/time"

export default function Clock() {
    const time = createPoll("", 1000, () => {
        return GLib.DateTime.new_now_local().format("%H:%M")!
    })
    return (
        <box class="hoverable">
            <label label={time} />
        </box>
    )
}
