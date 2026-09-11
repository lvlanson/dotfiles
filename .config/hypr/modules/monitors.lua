require("modules.layouts")
-- LG OLED TV
hl.monitor({
	output = "HDMI-A-1",
	mode = "3840x2160",
	position = "0x0",
	scale = 1,
})

-- LG Monitor
hl.monitor({
	output = "DP-1",
	mode = "3840x2160",
	position = "3840x0",
	scale = 1.6,
})

hl.workspace_rule({
	monitor = "HDMI-A-1",
	workspace = "1",
	layout = "lua:6_zones",
	default = true,
})

hl.workspace_rule({
	monitor = "DP-3",
	workspace = "2",
	layout = "lua:split_33_67",
	default = true,
})
