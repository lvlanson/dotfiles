local wezterm = require("wezterm")

local config = wezterm.config_builder()

-- Appearance
config.color_scheme = "neobones_dark"
config.enable_tab_bar = false
-- only the background is transparent, text stays solid (Hyprland blurs behind it)
config.window_background_opacity = 0.6

-- cursor and selection in the accent of the desktop (written by the bar,
-- ags/modules/theme.ts). Watched, so open terminals change along
local accent_file = os.getenv("HOME") .. "/.local/state/hypr/accent"
wezterm.add_to_config_reload_watch_list(accent_file)
local file = io.open(accent_file, "r")
local hex = file and (file:read("l") or ""):match("^%x%x%x%x%x%x$")
if file then
	file:close()
end
if hex then
	config.colors = {
		cursor_bg = "#" .. hex,
		cursor_border = "#" .. hex,
		cursor_fg = "#0f1a20",
		selection_bg = "#" .. hex,
		selection_fg = "#0f1a20",
	}
end

-- Font
config.font = wezterm.font_with_fallback({ "GeistMono Nerd Font Mono", "Symbols Nerd Font Mono" })
-- config.font = wezterm.font("GohuFont 14 Nerd Font Mono")
-- config.font = wezterm.font("Inconsolata Nerd Font Mono")
-- config.font = wezterm.font("Lekton Nerd Font Mono")
config.font_size = 14

-- Plugins
-- local modal = wezterm.plugin.require("https://github.com/MLFlexer/modal.wezterm")
-- modal.apply_to_config(config)
-- modal.set_default_keys(config)

config.skip_close_confirmation_for_processes_named = {
	"bluetui",
	"btm",
}

return config
