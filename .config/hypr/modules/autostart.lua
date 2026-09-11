hl.on("hyprland.start", function()
	-- initiate systemd services
	hl.dispatch(hl.dsp.exec_cmd("dbus-update-activation-environment --systemd WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user import-environment WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"))
	hl.dispatch(hl.dsp.exec_cmd("dbus-update-activation-environment --systemd WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user start hyprland-session.target"))
	hl.dispatch(hl.dsp.exec_cmd("systemctl --user start elephant hyprpolkitagent hypridle hyprsunset"))
	-- start bar
	hl.dispatch(hl.dsp.exec_cmd(bar))
	-- start wallpaper daemon
	hl.dispatch(hl.dsp.exec_cmd(awww_daemon))
	-- setup temp folder for screenshots
	hl.dispatch(hl.dsp.exec_cmd("mkdir -p /tmp/grim/"))
	-- shelly
	hl.dispatch(hl.dsp.exec_cmd("GTK_THEME=Adwaita-dark shelly-notifications &"))
	-- mullvad-vpn
	hl.dispatch(hl.dsp.exec_cmd("mullvad-vpn"))
	-- setup primary display by moving mouse to the correct display
	hl.timer(function()
		hl.dsp.focus({ workspace = 2 })
		hl.dispatch(hl.dsp.cursor.move({ x = 1920, y = 1080 }))
	end, { timeout = 100, type = "oneshot" })
end)
