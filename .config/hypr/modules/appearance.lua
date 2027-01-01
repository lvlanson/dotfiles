-- window look (the only decoration block: general.lua has the behaviour)
hl.config({
	decoration = {
		blur = {
			enabled = true,
			passes = 3,
			new_optimizations = true,
			ignore_opacity = true,
			contrast = 0.7,
			variant = "frost",
			water = {
				radius = 60,
			},
			glass = {
				refraction = 10, -- 0-20  default: 20
				size = 60, --		4-512 default: 40
				roughness = 0.5, -- 0-1   default: 1.0
			},
			vibrancy = 0.1,
			vibrancy_darkness = 1, -- 0-1 default: 0
		},
		shadow = {
			enabled = true,
		},
		glow = {
			enabled = true,
			range = 6,
			render_power = 4,
			color = "rgba(183, 243, 255, 1)",
		},
		rounding = 4,
		inactive_opacity = 0.85,
		active_opacity = 0.93,
	},
})
