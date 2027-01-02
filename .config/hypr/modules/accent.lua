-- The accent colour and the glow of the desktop, picked in the bar's settings
-- window (Look). ags/modules/theme.ts writes them to ~/.local/state/hypr/accent
-- ("b7f3ff", then the style), so the windows always glow like the bar.
local FILE = (os.getenv("XDG_STATE_HOME") or (os.getenv("HOME") .. "/.local/state")) .. "/hypr/accent"
local DEFAULT = "b7f3ff"

local M = { hex = DEFAULT, glow = "full" }

local file = io.open(FILE, "r")
if file then
	M.hex = (file:read("l") or ""):match("^%x%x%x%x%x%x$") or DEFAULT
	M.glow = file:read("l") or "full"
	file:close()
end

-- the window version of each style in the bar (theme.ts: glowCss).
-- Hyprland's "glow" shines into the window; light around it, like the bar's
-- islands have, is a shadow in the accent colour
local function decoration(hex, style)
	local none = "rgba(00000000)"
	local accent = "rgb(" .. hex .. ")"
	local glow = { enabled = true, range = 6, render_power = 4, color = accent, color_inactive = accent }
	local shadow = { enabled = true, range = 4, render_power = 3, offset = { 0, 0 }, color = "rgba(1a1a1aee)", color_inactive = "rgba(1a1a1aee)" }
	local border = accent
	if style == "active" then
		glow.color_inactive = none
	elseif style == "neon" then
		-- a thin line with soft light around it, calmer than in the bar: windows
		-- are large and only 8px apart, more would reach into the next one
		glow.enabled = false
		border = "rgba(" .. hex .. "b3)"
		shadow = { enabled = true, range = 10, render_power = 3, offset = { 0, 0 }, color = "rgba(" .. hex .. "48)", color_inactive = none }
	elseif style == "under" then
		glow.enabled = false
		border = "rgba(" .. hex .. "60)"
		shadow = { enabled = true, range = 12, render_power = 3, offset = { 0, 5 }, color = "rgba(" .. hex .. "d0)", color_inactive = none }
	elseif style == "off" then
		glow.enabled = false
		border = "rgba(ffffff28)"
		shadow = { enabled = true, range = 14, render_power = 3, offset = { 0, 3 }, color = "rgba(00000099)", color_inactive = "rgba(00000055)" }
	end
	return { glow = glow, shadow = shadow }, border
end

local function plugin_loaded(name)
	for _, plugin in ipairs(hl.get_loaded_plugins()) do
		if plugin.name == name then
			return true
		end
	end
	return false
end

-- called by the bar when something changes: `hyprctl eval 'apply_accent("b7f3ff", "neon")'`
function apply_accent(hex, style)
	M.hex = hex:match("^%x%x%x%x%x%x$") or DEFAULT
	M.glow = style or M.glow
	local look, border = decoration(M.hex, M.glow)
	hl.config({ decoration = look, general = { col = { active_border = border } } })
	if plugin_loaded("hyprexpo") then
		hl.config({ plugin = { hyprexpo = { border_color_current = "rgb(" .. M.hex .. ")" } } })
	end
	if plugin_loaded("HyprCapture") then
		hl.config({ plugin = { hyprcapture = { thumbnail_border_color = "#" .. M.hex } } })
	end
end

M.decoration = decoration

return M
