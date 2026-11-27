-- LG OLED TV
hl.monitor({
	output = "HDMI-A-1",
	mode = "3840x2160",
	position = "0x0",
	scale = 1,
})

-- LG Monitor
hl.monitor({
	output = "DP-3",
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

local WORKSPACES_PER_MONITOR = 9

-- Single source of truth: geometry AND layout for each output.
local monitor_setup = {
	-- LG OLED TV
	["HDMI-A-1"] = {
		mode = "3840x2160",
		position = "0x0",
		scale = 1,
		layout = "lua:6_zones",
	},
	-- LG Monitor
	["DP-3"] = {
		mode = "3840x2160",
		position = "3840x0",
		scale = 1.6,
		layout = "lua:split_33_67",
	},
}

-- Used for any monitor you plug in that has no entry above.
local DEFAULT_LAYOUT = "lua:split_33_67"

for output, cfg in pairs(monitor_setup) do
	hl.monitor({
		output = output,
		mode = cfg.mode,
		position = cfg.position,
		scale = cfg.scale,
	})
end

-- Workspace numbering scheme:
--   monitor 0 -> workspaces  1 .. 10
--   monitor 1 -> workspaces 11 .. 20
--   monitor 2 -> workspaces 21 .. 30
-- "slot" is what you press (1..10), the real id is derived from the monitor.
local function workspace_id(monitor_id, slot)
	return tostring(monitor_id * WORKSPACES_PER_MONITOR + slot)
end

local function create_workspaces(monitor)
	local cfg = monitor_setup[monitor.name]
	local layout = (cfg and cfg.layout) or DEFAULT_LAYOUT

	for slot = 1, WORKSPACES_PER_MONITOR do
		hl.workspace_rule({
			workspace = workspace_id(monitor.id, slot),
			monitor = monitor.name,
			layout = layout,
			default = (slot == 1),
		})
	end
end

-- Build rules for everything currently connected...
for _, monitor in ipairs(hl.get_monitors()) do
	create_workspaces(monitor)
end

-- ...and for anything hotplugged later.
hl.on("monitor.added", create_workspaces)

return {
	workspaces_per_monitor = WORKSPACES_PER_MONITOR,
	workspace_id = workspace_id,
}
