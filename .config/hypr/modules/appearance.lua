local accent = require("modules.accent")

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
		-- like the tiles in the bar's panels
		rounding = 8,
		inactive_opacity = 0.85,
		active_opacity = 0.93,
	},
})

-- glow and shadow in the style picked for the bar (accent.lua)
apply_accent(accent.hex, accent.glow)

-- the bar and its panels are glass. Below this opacity nothing is blurred: that
-- leaves out the glow around them
hl.layer_rule({ match = { namespace = "^bar$" }, blur = true, blur_popups = true, ignore_alpha = 0.6 })
