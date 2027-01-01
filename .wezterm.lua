local wezterm = require("wezterm")

local config = wezterm.config_builder()

-- Appearance
config.color_scheme = "neobones_dark"
config.enable_tab_bar = false
-- only the background is transparent, text stays solid (Hyprland blurs behind it)
config.window_background_opacity = 0.6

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
