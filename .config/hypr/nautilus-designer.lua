-- Written by Nautilus Designer; replaced on every Apply.
hl.window_rule({
	name = "nautilus-designer",
	match = { class = "^org\\.gnome\\.Nautilus$" },
	no_blur = false,
	-- true: show only the wallpaper, not the windows behind
	xray = false,
	-- Nautilus sets its own transparency, so text stays fully opaque
	opacity = "1.0 override 1.0 override 1.0 override",
})
