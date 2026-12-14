-- Per-machine settings from the bar's settings window (ags/modules/Settings).
-- ags writes them to ~/.local/state/hypr/device-settings.lua, which is not in
-- the dotfiles, so a laptop and a desktop can differ. Touchpad options switch
-- live (`hyprctl eval 'apply_device_settings()'`), the swipe gesture on reload.

local FILE = (os.getenv("XDG_STATE_HOME") or (os.getenv("HOME") .. "/.local/state")) .. "/hypr/device-settings.lua"

local DEFAULTS = {
    tap_to_click = true,
    natural_scroll = false,
    disable_while_typing = true,
    swipe = true,
    swipe_fingers = 3,
}

local function read()
    local settings = {}
    for key, value in pairs(DEFAULTS) do
        settings[key] = value
    end
    local ok, saved = pcall(dofile, FILE)
    if ok and type(saved) == "table" then
        for key, value in pairs(saved) do
            if DEFAULTS[key] ~= nil and type(value) == type(DEFAULTS[key]) then
                settings[key] = value
            end
        end
    end
    return settings
end

local function apply_input(settings)
    hl.config({
        input = {
            touchpad = {
                tap_to_click = settings.tap_to_click,
                natural_scroll = settings.natural_scroll,
                disable_while_typing = settings.disable_while_typing,
            },
        },
    })
end

local settings = read()
apply_input(settings)

-- swiping goes through the monitor's own workspaces; creating new ones would
-- give ids outside its block (see monitors.lua)
hl.config({ gestures = { workspace_swipe_create_new = false } })
if settings.swipe then
    hl.gesture({ fingers = settings.swipe_fingers, direction = "horizontal", action = "workspace" })
end

function apply_device_settings()
    apply_input(read())
end
