local monitors = require("modules.monitors")

hl.on("hyprland.start", function()
	-- initiate systemd services
	hl.dispatch(hl.dsp.exec_cmd("dbus-update-activation-environment --systemd WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user import-environment WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user start hyprland-session.target"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user start elephant hypridle"))
	-- start bar
	hl.dispatch(hl.dsp.exec_cmd(bar))
	-- app launcher service: walker opens instantly and keeps its state
	hl.dispatch(hl.dsp.exec_cmd(walker))
	-- start wallpaper daemon
	hl.dispatch(hl.dsp.exec_cmd(awww_daemon))
	-- shelly
	hl.dispatch(hl.dsp.exec_cmd("GTK_THEME=Adwaita-dark shelly-notifications &"))
	-- mullvad-vpn
	hl.dispatch(hl.dsp.exec_cmd("mullvad-vpn"))
	-- setup primary display: focus its first workspace and move the mouse to its center
	hl.timer(function()
		-- Hyprland places the first workspaces before the rules from monitors.lua
		-- exist, so the second monitor can start on a stray id like 10
		monitors.repair_workspaces()
		local main = monitors.main_monitor()
		if main then
			hl.dispatch(hl.dsp.focus({ workspace = monitors.workspace_id(main.name, 1) }))
			hl.dispatch(hl.dsp.cursor.move({
				x = main.x + main.width / main.scale / 2,
				y = main.y + main.height / main.scale / 2,
			}))
		end
	end, { timeout = 100, type = "oneshot" })
end)
