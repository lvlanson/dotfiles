hl.config({
	cursor = {
		no_warps = true,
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
