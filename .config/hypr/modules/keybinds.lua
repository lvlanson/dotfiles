require("modules.globals")
local layouts = require("modules.layouts")

-- Keybindings
hl.bind(mainMod .. " + Q", hl.dsp.exec_cmd(terminal))
hl.bind(mainMod .. " + C", hl.dsp.window.close())
hl.bind(
	mainMod .. " + M",
	hl.dsp.exec_cmd("command -v hyprshutdown >/dev/null 2>&1 && hyprshutdown || hyprctl dispatch 'hl.dsp.exit()'")
)
hl.bind(mainMod .. " + E", hl.dsp.exec_cmd(fileManager))
hl.bind(mainMod .. " + A", hl.dsp.exec_cmd("~/.local/bin/omatunes"))
hl.bind(mainMod .. " + V", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mainMod .. " + B", hl.dsp.exec_cmd(browser))
hl.bind(mainMod .. " + D", hl.dsp.exec_cmd("discord"))
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"))
hl.bind(mainMod .. " + W", hl.dsp.exec_cmd("waypaper --random > /dev/null 2>&1"))
hl.bind(mainMod .. " + Return", hl.dsp.exec_cmd("walker"))
hl.bind(" + CTRL + ALT + Delete", hl.dsp.exec_cmd("wezterm start $HOME/.cargo/bin/ytop"))
hl.bind(mainMod .. " + S", hl.dsp.exec_cmd(screenshot))
hl.bind(mainMod .. " + R", hl.dsp.exec_cmd("ags quit & ags run"))
hl.bind(mainMod .. " + F", function()
	hl.dsp.window.fullscreen_state({ internal = 1, client = 1, action = "toggle", window = hl.get_active_window() })
end)
hl.bind(mainMod .. " + O", hl.dsp.exec_cmd("flatpak run md.obsidian.Obsidian"))
hl.bind(mainMod .. " + Escape", hl.dsp.exec_cmd("systemctl suspend"))
hl.bind(mainMod .. " + CTRL + Escape", hl.dsp.exec_cmd("shutdown now"))
-- debugger
hl.bind(
	mainMod .. " + CTRL + D",
	hl.dsp.exec_cmd(
		"wezterm start socat -u UNIX-CONNECT:$XDG_RUNTIME_DIR/hypr/$HYPRLAND_INSTANCE_SIGNATURE/.socket2.sock -"
	)
)

--hl.bind(mainMod .. " + O", hl.get_active_window().fullscreen_client)
hl.bind(mainMod .. " + CTRL + L", function()
	hl.dispatch(
		hl.dsp.exec_cmd(
			"ln -sf `awww query | sed 's|.*image:||' | sort -u | head -n 1 | tr -d '\n\r '` ~/.config/wallpaper/current_wp.jpg"
		)
	)
	hl.dispatch(hl.dsp.exec_cmd("hyprlock"))
end)
hl.bind(mainMod .. " + escape", hl.dsp.exec_cmd("hyprctl reload"))
-- Mousebindings
hl.bind(
	"XF86AudioRaiseVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%+"),
	{ repeating = true }
)
hl.bind(
	"XF86AudioLowerVolume",
	hl.dsp.exec_cmd("wpctl set-volume -l 1.4 @DEFAULT_AUDIO_SINK@ 2.5%-"),
	{ repeating = true }
)

-- WINDOW BINDINGS
hl.bind(mainMod .. " + plus", hl.dsp.window.move({ monitor = "+1" }))
hl.bind(mainMod .. " + minus", hl.dsp.window.move({ monitor = "-1" }))
hl.bind(mainMod .. " + H", hl.dsp.window.swap({ direction = "left" }))
hl.bind(mainMod .. " + J", hl.dsp.window.swap({ direction = "down" }))
hl.bind(mainMod .. " + K", hl.dsp.window.swap({ direction = "up" }))
hl.bind(mainMod .. " + L", hl.dsp.window.swap({ direction = "right" }))

hl.bind(mainMod .. " + ALT + H", hl.dsp.focus({ direction = "left" }))
hl.bind(mainMod .. " + ALT + K", hl.dsp.focus({ direction = "up" }))
hl.bind(mainMod .. " + ALT + J", hl.dsp.focus({ direction = "down" }))
hl.bind(mainMod .. " + ALT + L", hl.dsp.focus({ direction = "right" }))

-- move the edges of the focused tile of the custom layouts (see layouts.lua)
hl.bind(mainMod .. " + CTRL + Right", hl.dsp.layout("move right 0.03"), { repeating = true })
hl.bind(mainMod .. " + CTRL + Left", hl.dsp.layout("move left 0.03"), { repeating = true })
hl.bind(mainMod .. " + CTRL + Up", hl.dsp.layout("move up 0.03"), { repeating = true })
hl.bind(mainMod .. " + CTRL + Down", hl.dsp.layout("move down 0.03"), { repeating = true })
hl.bind(mainMod .. " + CTRL + 0", hl.dsp.layout("reset"))
-- drag the line between two tiles, or SUPER + right drag anywhere in a tile
hl.bind("mouse:272", function()
	layouts.start_drag("border")
end, { non_consuming = true })
hl.bind(mainMod .. " + mouse:273", function()
	layouts.start_drag("nearest")
end)
hl.bind("mouse:272", layouts.stop_drag, { release = true, non_consuming = true, ignore_mods = true })
hl.bind("mouse:273", layouts.stop_drag, { release = true, non_consuming = true, ignore_mods = true })
