-- window look (the only decoration block: general.lua has the behaviour)
hl.config({
	decoration = {
		blur = {
			enabled = true,
			size = 7,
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
			color = "rgba(183, 243, 255, 1)",
		},
		rounding = 4,
		inactive_opacity = 0.89,
		active_opacity = 0.95,
	},
})
