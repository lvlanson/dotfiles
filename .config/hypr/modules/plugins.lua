-- Plugins
--
-- hyprexpo:    workspace overview (SUPER + Tab), built from ~/.local/src/hyprexpo
-- hyprcapture: screenshots (SUPER + S ...), built from ~/.local/src/hyprcapture,
--              helper in ~/.local/bin/hyprcapture-ui
-- Both must match the running Hyprland version:
-- after a Hyprland update run  bash ~/.config/hypr/scripts/update-plugins.sh
local accent = require("modules.accent")
local PLUGIN_DIR = os.getenv("HOME") .. "/.local/lib/hyprland/"

-- declarative: must run on every config pass, Hyprland loads the plugins after
-- the first pass and reloads the config so the options below become available
hl.plugin.load(PLUGIN_DIR .. "hyprexpo.so")
hl.plugin.load(PLUGIN_DIR .. "hyprcapture.so")

local function is_loaded(name)
    for _, plugin in ipairs(hl.get_loaded_plugins()) do
        if plugin.name == name then
            return true
        end
    end
    return false
end

-- "<output> first <id>" for every monitor: its own 9 workspaces (monitors.lua)
local function expo_workspaces()
    local monitors = require("modules.monitors")
    local parts = {}
    for _, monitor in ipairs(hl.get_monitors() or {}) do
        parts[#parts + 1] = monitor.name .. " first " .. monitors.workspace_id(monitor.name, 1)
    end
    parts[#parts + 1] = "center current"
    return table.concat(parts, ", ")
end

if is_loaded("hyprexpo") then
    hl.config({
        plugin = {
            hyprexpo = {
                -- 3 x 3 grid = the 9 workspaces of a monitor (see monitors.lua)
                columns = 3,
                gaps_in = 8,
                gaps_out = 0,
                bg_col = "rgb(111111)",
                workspace_method = expo_workspaces(),
                -- label the tiles 1 .. 9 like the workspace names
                label_text_mode = "token",
                label_token_map = "1,2,3,4,5,6,7,8,9",
                -- same halo color as the bar and window glow
                border_color_current = "rgb(" .. accent.hex .. ")",
                tile_rounding = 4,
            },
        },
    })

    -- a monitor plugged in later needs its line too
    hl.on("monitor.added", function()
        hl.config({ plugin = { hyprexpo = { workspace_method = expo_workspaces() } } })
    end)

    -- overview on every monitor, click a tile or use the arrow keys + enter
    hl.bind(mainMod .. " + Tab", function()
        hl.plugin.hyprexpo.expo("toggle all")
    end, { description = "Workspaces: Overview of all workspaces" })
end

if is_loaded("HyprCapture") then
    -- defaults: saves to ~/Pictures/Screenshots, copies to the clipboard, shows a thumbnail;
    -- recording starts from the record icon in the capture toolbar
    -- result thumbnail in the bar's style; the toolbar colours come from
    -- ~/.config/hyprcapture/palette.ini (local patch, see update-plugins.sh)
    hl.config({
        plugin = {
            hyprcapture = {
                thumbnail_rounding = 12,
                thumbnail_border_size = 2,
                thumbnail_border_color = "#" .. accent.hex,
            },
        },
    })

    local capture = hl.plugin.hyprcapture
    hl.bind(mainMod .. " + S", function()
        capture.open_editor("region")
    end, { description = "Screenshots: Area, then annotate" })
    hl.bind(mainMod .. " + SHIFT + S", function()
        capture.open("region")
    end, { description = "Screenshots: Area" })
    hl.bind(mainMod .. " + ALT + S", function()
        capture.open("window")
    end, { description = "Screenshots: Window" })
    hl.bind(mainMod .. " + CTRL + S", function()
        capture.open("fullscreen")
    end, { description = "Screenshots: Full screen" })
end
