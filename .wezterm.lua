local wezterm = require("wezterm")

local config = wezterm.config_builder()

-- Appearance
config.color_scheme = "neobones_dark"
config.enable_tab_bar = false

-- Font
config.font = wezterm.font("GeistMono Nerd Font Mono")
-- config.font = wezterm.font("GohuFont 14 Nerd Font Mono")
-- config.font = wezterm.font("Inconsolata Nerd Font Mono")
-- config.font = wezterm.font("Lekton Nerd Font Mono")
config.font_size = 14

-- Plugins
-- local modal = wezterm.plugin.require("https://github.com/MLFlexer/modal.wezterm")
-- modal.apply_to_config(config)
-- modal.set_default_keys(config)

return config
