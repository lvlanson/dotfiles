hl.config({
	cursor = {
		no_warps = true,
	},
	decoration = {
		blur = {
			enabled = true,
			size = 5,
			noise = 0.1,
			passes = 4,
		},
		shadow = {
			enabled = true,
		},
		glow = {
			enabled = true,
			range = 8,
			render_power = 4,
		},
		rounding = 4,
		inactive_opacity = 0.90,
		active_opacity = 0.98,
	},
	input = {
		kb_layout = "de",
		kb_variant = "",
		follow_mouse = 2,
	},
	general = {
		gaps_in = 0,
		gaps_out = 0,
		-- off: it swallows the mouse release, so the lua border drag in layouts.lua never stops
		resize_on_border = false,
		col = {
			inactive_border = "rgb(0,0,0)",
		},
	},
})
