require("modules.globals")
local layouts = require("modules.layouts")
local monitors = require("modules.monitors")

-- Every bind carries a description "Category: what it does". The keybind
-- overview (SUPER + F1, ags/modules/Keybinds) reads them from `hyprctl binds`,
-- groups them by category and merges binds with the same description.
local function desc(text, opts)
	opts = opts or {}
	opts.description = text
	return opts
end

-- APPS
hl.bind(mainMod .. " + Q", hl.dsp.exec_cmd(terminal), desc("Apps: Terminal"))
hl.bind(mainMod .. " + Return", hl.dsp.exec_cmd("walker"), desc("Apps: App launcher"))
hl.bind(mainMod .. " + E", hl.dsp.exec_cmd(fileManager), desc("Apps: File manager"))
hl.bind(mainMod .. " + B", hl.dsp.exec_cmd(browser), desc("Apps: Browser"))
hl.bind(mainMod .. " + D", hl.dsp.exec_cmd("discord"), desc("Apps: Discord"))
hl.bind(mainMod .. " + O", hl.dsp.exec_cmd("flatpak run md.obsidian.Obsidian"), desc("Apps: Obsidian"))
hl.bind(mainMod .. " + A", hl.dsp.exec_cmd("~/.local/bin/omatunes"), desc("Apps: Music player"))
hl.bind("CTRL + ALT + Delete", hl.dsp.exec_cmd("wezterm start btm"), desc("Apps: System monitor"))
hl.bind(mainMod .. " + SHIFT + W", hl.dsp.exec_cmd("zapfast"), desc("Apps: Whatsapp"))
hl.bind(mainMod .. " + T", hl.dsp.exec_cmd("flatpak run com.github.taiko2k.tauonmb"))
-- screenshots: HyprCapture binds in plugins.lua
hl.bind(mainMod .. " + W", hl.dsp.exec_cmd("waypaper --random > /dev/null 2>&1"), desc("Apps: Random wallpaper"))
-- clipboard history (filled by cliphist, see autostart.lua), pick an entry to copy it again
hl.bind(
	mainMod .. " + SHIFT + V",
	hl.dsp.exec_cmd("cliphist list | walker --dmenu -p 'Clipboard' | cliphist decode | wl-copy"),
	desc("Apps: Clipboard history")
)
hl.bind(mainMod .. " + F1", hl.dsp.exec_cmd("ags request keybinds"), desc("Apps: Show this keybind overview"))
-- debugger
hl.bind(
	mainMod .. " + CTRL + D",
	hl.dsp.exec_cmd(
		"wezterm start socat -u UNIX-CONNECT:$XDG_RUNTIME_DIR/hypr/$HYPRLAND_INSTANCE_SIGNATURE/.socket2.sock -"
	),
	desc("Apps: Hyprland event log")
)

-- WINDOW BINDINGS
hl.bind(mainMod .. " + C", hl.dsp.window.close(), desc("Windows: Close"))
hl.bind(mainMod .. " + V", hl.dsp.window.float({ action = "toggle" }), desc("Windows: Toggle floating"))
hl.bind(mainMod .. " + F", function()
	hl.dispatch(
		hl.dsp.window.fullscreen_state({ internal = 1, client = 1, action = "toggle", window = hl.get_active_window() })
	)
end, desc("Windows: Toggle fullscreen"))
hl.bind(mainMod .. " + plus", hl.dsp.window.move({ monitor = "+1" }), desc("Windows: Move to next monitor"))
hl.bind(mainMod .. " + minus", hl.dsp.window.move({ monitor = "-1" }), desc("Windows: Move to previous monitor"))
hl.bind(
	mainMod .. " + H",
	hl.dsp.window.swap({ direction = "left" }),
	desc("Windows: Swap with the one left / down / up / right")
)
hl.bind(
	mainMod .. " + J",
	hl.dsp.window.swap({ direction = "down" }),
	desc("Windows: Swap with the one left / down / up / right")
)
hl.bind(
	mainMod .. " + K",
	hl.dsp.window.swap({ direction = "up" }),
	desc("Windows: Swap with the one left / down / up / right")
)
hl.bind(
	mainMod .. " + L",
	hl.dsp.window.swap({ direction = "right" }),
	desc("Windows: Swap with the one left / down / up / right")
)
hl.bind(mainMod .. " + SHIFT + H", function()
	monitors.focus_direction("left")
end, desc("Windows: Focus the one left / down / up / right"))
hl.bind(mainMod .. " + SHIFT + J", function()
	monitors.focus_direction("down")
end, desc("Windows: Focus the one left / down / up / right"))
hl.bind(mainMod .. " + SHIFT + K", function()
	monitors.focus_direction("up")
end, desc("Windows: Focus the one left / down / up / right"))
hl.bind(mainMod .. " + SHIFT + L", function()
	monitors.focus_direction("right")
end, desc("Windows: Focus the one left / down / up / right"))
-- move a window by holding SUPER and dragging it
hl.bind(mainMod .. " + mouse:272", hl.dsp.window.drag(), { mouse = true })

-- WORKSPACE BINDINGS
-- 1-9 are slots on the focused monitor (see monitors.lua for the numbering)
-- SUPER + 1-9           go to the slot
-- SUPER + SHIFT + 1-9   move the focused window to the slot
for slot = 1, monitors.workspaces_per_monitor do
	hl.bind(mainMod .. " + " .. slot, function()
		local id = monitors.active_workspace_id(slot)
		if id then
			hl.dispatch(hl.dsp.focus({ workspace = id }))
		end
	end, desc("Workspaces: Go to workspace"))
	hl.bind(mainMod .. " + SHIFT + " .. slot, function()
		local id = monitors.active_workspace_id(slot)
		if id then
			hl.dispatch(hl.dsp.window.move({ workspace = id }))
		end
	end, desc("Workspaces: Move window to workspace"))
end
-- SUPER + ALT + 1-4     go to the monitor, counted from left to right
for n = 1, 4 do
	hl.bind(mainMod .. " + ALT + " .. n, function()
		monitors.focus_monitor(n)
	end, desc("Workspaces: Go to monitor (left to right)"))
end
-- SUPER + ^             back to the workspace focused before on this monitor
hl.bind(
	mainMod .. " + asciicircum",
	hl.dsp.focus({ workspace = "previous_per_monitor" }),
	desc("Workspaces: Back to the previous workspace")
)
-- scroll through the workspaces in use on the focused monitor
hl.bind(
	mainMod .. " + mouse_down",
	hl.dsp.focus({ workspace = "m+1" }),
	desc("Workspaces: Next / previous workspace in use")
)
hl.bind(
	mainMod .. " + mouse_up",
	hl.dsp.focus({ workspace = "m-1" }),
	desc("Workspaces: Next / previous workspace in use")
)

-- LAYOUT: move the edges of the focused tile of the custom layouts (see layouts.lua)
hl.bind(
	mainMod .. " + CTRL + Left",
	hl.dsp.layout("move left 0.03"),
	desc("Layout: Move the tile edge", { repeating = true })
)
hl.bind(
	mainMod .. " + CTRL + Down",
	hl.dsp.layout("move down 0.03"),
	desc("Layout: Move the tile edge", { repeating = true })
)
hl.bind(
	mainMod .. " + CTRL + Up",
	hl.dsp.layout("move up 0.03"),
	desc("Layout: Move the tile edge", { repeating = true })
)
hl.bind(
	mainMod .. " + CTRL + Right",
	hl.dsp.layout("move right 0.03"),
	desc("Layout: Move the tile edge", { repeating = true })
)
hl.bind(mainMod .. " + CTRL + 0", hl.dsp.layout("reset"), desc("Layout: Reset the tile sizes"))
-- drag the line between two tiles, or SUPER + right drag anywhere in a tile
hl.bind("mouse:272", function()
	layouts.start_drag("border")
end, desc("Layout: Drag the line between two tiles", { non_consuming = true }))
hl.bind(mainMod .. " + mouse:273", function()
	layouts.start_drag("nearest")
end, desc("Layout: Resize the tile under the cursor"))
hl.bind("mouse:272", layouts.stop_drag, { release = true, non_consuming = true, ignore_mods = true })
hl.bind("mouse:273", layouts.stop_drag, { release = true, non_consuming = true, ignore_mods = true })

-- MEDIA KEYS (locked: they also work on the lock screen)
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"), desc("Media: Play / pause", { locked = true }))
hl.bind("XF86AudioNext", hl.dsp.exec_cmd("playerctl next"), desc("Media: Next track", { locked = true }))
hl.bind("XF86AudioPrev", hl.dsp.exec_cmd("playerctl previous"), desc("Media: Previous track", { locked = true }))
hl.bind("XF86AudioStop", hl.dsp.exec_cmd("playerctl stop"), desc("Media: Stop", { locked = true }))
hl.bind(mainMod .. " + SHIFT + A", hl.dsp.exec_cmd("ags request visualizer"), desc("Media: Show / hide the visualizer"))
hl.bind(mainMod .. " + CTRL + A", hl.dsp.exec_cmd("ags request quicksettings output"), desc("Media: Volume mixer"))
hl.bind(
	"XF86AudioRaiseVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%+"),
	desc("Media: Volume up / down", { repeating = true, locked = true })
)
hl.bind(
	"XF86AudioLowerVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%-"),
	desc("Media: Volume up / down", { repeating = true, locked = true })
)
hl.bind(
	"XF86AudioMute",
	hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle"),
	desc("Media: Mute", { locked = true })
)
hl.bind(
	"XF86AudioMicMute",
	hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SOURCE@ toggle"),
	desc("Media: Mute microphone", { locked = true })
)
-- brightness of a laptop's screen (no effect without a backlight), shown in the OSD
hl.bind(
	"XF86MonBrightnessUp",
	hl.dsp.exec_cmd("brightnessctl -c backlight -e4 -n2 set 5%+ && ags request osd brightness"),
	desc("Media: Brightness up / down", { repeating = true, locked = true })
)
hl.bind(
	"XF86MonBrightnessDown",
	hl.dsp.exec_cmd("brightnessctl -c backlight -e4 -n2 set 5%- && ags request osd brightness"),
	desc("Media: Brightness up / down", { repeating = true, locked = true })
)

-- SYSTEM
hl.bind(mainMod .. " + CTRL + L", function()
	-- no second instance if the screen is already locked
	hl.dispatch(hl.dsp.exec_cmd("~/.config/hypr/scripts/update-lock-wallpaper.sh; pidof hyprlock || hyprlock"))
end, desc("System: Lock screen"))
hl.bind(mainMod .. " + Escape", hl.dsp.exec_cmd("systemctl suspend"), desc("System: Suspend"))
hl.bind(
	mainMod .. " + F12",
	hl.dsp.exec_cmd("~/.config/hypr/scripts/stream-display.sh wake"),
	desc("System: Screens on while streaming a game", { locked = true })
)
hl.bind(
	mainMod .. " + CTRL + Escape",
	hl.dsp.exec_cmd("ags request power shutdown"),
	desc("System: Shut down (asks first)")
)
hl.bind(mainMod .. " + M", hl.dsp.exec_cmd("ags request power logout"), desc("System: Log out (asks first)"))
-- restart the bar (ags) / reload the hyprland config
hl.bind(mainMod .. " + R", hl.dsp.exec_cmd("ags quit; ags run"), desc("System: Restart the bar"))
hl.bind(mainMod .. " + SHIFT + R", hl.dsp.reload_config(), desc("System: Reload the Hyprland config"))
