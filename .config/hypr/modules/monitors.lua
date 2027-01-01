-- Monitors and their workspaces
--
-- Monitors are known by their description (make, model, serial), never by the
-- connector (HDMI-A-1, DP-3, eDP-1, ...), so the same config works on any
-- machine and no matter which port a screen is plugged into.
--
-- Every monitor owns WORKSPACES_PER_MONITOR workspaces, named 1 .. 9 on each
-- monitor. The keys 1-9 select a "slot" on the focused monitor. Hyprland needs
-- unique workspace ids, so every monitor gets its own block of ids the first
-- time it is seen, kept in the state file: the first monitor 1 .. 9, the next
-- 11 .. 19, and so on.
--
-- The main monitor (picked in the bar's layout panel) has the bar, the
-- notifications and the focus at startup. Unless one is picked: the built-in
-- screen of a laptop, else the leftmost monitor.

local WORKSPACES_PER_MONITOR = 9
-- the block size, 10 keeps the ids readable: the last digit is the slot
local WORKSPACE_BLOCK = 10

-- geometry and layout of known monitors, by description; any other monitor
-- gets its preferred mode, is placed automatically and keeps DEFAULT_LAYOUT
local monitor_setup = {
    ["LG Electronics LG TV SSCR2 0x01010101"] = {
        mode = "3840x2160",
        position = "0x0",
        scale = 1,
        layout = "lua:6_zones",
    },
    ["LG Electronics LG Ultra HD 0x00005EE8"] = {
        mode = "3840x2160",
        position = "3840x0",
        scale = 1.6,
        layout = "lua:split_33_67",
    },
}

local DEFAULT_LAYOUT = "lua:split_33_67"

hl.monitor({ output = "", mode = "preferred", position = "auto", scale = "auto" })
for description, cfg in pairs(monitor_setup) do
    hl.monitor({
        output = "desc:" .. description,
        mode = cfg.mode,
        position = cfg.position,
        scale = cfg.scale,
    })
end

-- layouts the bar's layout picker offers ("lua:" = layouts.lua)
local LAYOUT_CHOICES = { "lua:6_zones", "lua:split_33_67", "dwindle", "monocle" }
for _, name in ipairs(require("modules.layouts").custom_layouts) do
    table.insert(LAYOUT_CHOICES, name)
end

local function is_choice(layout)
    for _, choice in ipairs(LAYOUT_CHOICES) do
        if choice == layout then
            return true
        end
    end
    return false
end

-- State, kept across restarts in ~/.local/state/hypr/monitors:
--   main <description>
--   block <index> <description>
--   layout <layout> <description>
local STATE_DIR = (os.getenv("XDG_STATE_HOME") or (os.getenv("HOME") .. "/.local/state")) .. "/hypr"
local STATE_FILE = STATE_DIR .. "/monitors"
local main_description = nil
local blocks = {}            -- description -> block index
local picked_layouts = {}    -- description -> layout

local function connected_monitors()
    return hl.get_monitors() or {}
end

-- what a monitor is stored under: its description, or "name:<connector>" for
-- monitors without one (virtual ones like STREAM)
local function key_of(monitor)
    if monitor.description and monitor.description ~= "" then
        return monitor.description
    end
    return "name:" .. monitor.name
end

-- the same monitor in Hyprland's rule syntax
local function selector_of(key)
    return key:match("^name:(.+)$") or ("desc:" .. key)
end

local function save_state()
    os.execute("mkdir -p '" .. STATE_DIR .. "'")
    local file = io.open(STATE_FILE, "w")
    if not file then
        return
    end
    if main_description then
        file:write("main " .. main_description .. "\n")
    end
    for description, index in pairs(blocks) do
        file:write("block " .. index .. " " .. description .. "\n")
    end
    for description, layout in pairs(picked_layouts) do
        file:write("layout " .. layout .. " " .. description .. "\n")
    end
    file:close()
end

do
    local file = io.open(STATE_FILE, "r")
    if file then
        for line in file:lines() do
            local key, rest = line:match("^(%S+)%s+(.+)$")
            if key == "main" then
                main_description = rest
            elseif key == "block" then
                local index, description = rest:match("^(%d+)%s+(.+)$")
                if index then
                    blocks[description] = tonumber(index)
                end
            elseif key == "layout" then
                local layout, description = rest:match("^(%S+)%s+(.+)$")
                if layout and is_choice(layout) then
                    picked_layouts[description] = layout
                end
            end
        end
        file:close()
    else
        -- first start with this file: keep the ids this desktop had before
        -- (TV 1 .. 9, LG monitor 11 .. 19) and the layouts picked by connector
        local index = 0
        for _, description in ipairs({ "LG Electronics LG TV SSCR2 0x01010101", "LG Electronics LG Ultra HD 0x00005EE8" }) do
            for _, monitor in ipairs(connected_monitors()) do
                if monitor.description == description then
                    blocks[description] = index
                    index = index + 1
                end
            end
        end
        local old = io.open(STATE_DIR .. "/monitor-layouts", "r")
        if old then
            for line in old:lines() do
                local output, layout = line:match("^(%S+)%s+(%S+)$")
                for _, monitor in ipairs(connected_monitors()) do
                    if monitor.name == output and is_choice(layout) then
                        picked_layouts[monitor.description] = layout
                    end
                end
            end
            old:close()
            os.remove(STATE_DIR .. "/monitor-layouts")
        end
        save_state()
    end
end

local function description_of(monitor_name)
    for _, monitor in ipairs(connected_monitors()) do
        if monitor.name == monitor_name then
            return key_of(monitor)
        end
    end
    return nil
end

-- block index of a monitor, a new monitor gets the next free block
local function block_of(description)
    if blocks[description] == nil then
        local next_index = 0
        for _, index in pairs(blocks) do
            next_index = math.max(next_index, index + 1)
        end
        blocks[description] = next_index
        save_state()
    end
    return blocks[description]
end

-- workspace id for slot (1 .. WORKSPACES_PER_MONITOR) on the given monitor (connector name)
local function workspace_id(monitor_name, slot)
    return block_of(description_of(monitor_name) or ("name:" .. monitor_name)) * WORKSPACE_BLOCK + slot
end

local function is_builtin(monitor)
    return monitor.name:match("^eDP") or monitor.name:match("^LVDS") or monitor.name:match("^DSI")
end

-- the connected main monitor: the picked one, else a laptop's screen, else the leftmost
local function main_monitor()
    local monitors = connected_monitors()
    for _, monitor in ipairs(monitors) do
        if key_of(monitor) == main_description then
            return monitor
        end
    end
    for _, monitor in ipairs(monitors) do
        if is_builtin(monitor) then
            return monitor
        end
    end
    table.sort(monitors, function(a, b) return a.x < b.x end)
    return monitors[1]
end

local function layout_of(key)
    local cfg = monitor_setup[key]
    return picked_layouts[key] or (cfg and cfg.layout) or DEFAULT_LAYOUT
end

-- the rules per monitor (by key_of), replaced when its layout changes
local rules = {}

local function create_workspaces(key)
    local layout = layout_of(key)
    local first = block_of(key) * WORKSPACE_BLOCK
    for _, rule in ipairs(rules[key] or {}) do
        rule:set_enabled(false)
    end
    rules[key] = {}

    for slot = 1, WORKSPACES_PER_MONITOR do
        table.insert(rules[key], hl.workspace_rule({
            workspace = tostring(first + slot),
            monitor = selector_of(key),
            layout = layout,
            default = (slot == 1),
            -- every monitor shows its own 1 .. 9, the ids behind them stay unique
            default_name = tostring(slot),
        }))
    end
end

-- monitor name and slot behind a workspace id, nil for ids outside the blocks (e.g. 10)
local function owner_of(id)
    local slot = id % WORKSPACE_BLOCK
    if slot < 1 or slot > WORKSPACES_PER_MONITOR then
        return nil
    end
    local index = (id - slot) / WORKSPACE_BLOCK
    for _, monitor in ipairs(connected_monitors()) do
        if blocks[key_of(monitor)] == index then
            return monitor.name, slot
        end
    end
    -- a monitor that is not connected right now
    for _, i in pairs(blocks) do
        if i == index then
            return "", slot
        end
    end
    return nil
end

-- does a workspace id belong to a virtual monitor (STREAM, FALLBACK)?
local function is_virtual_workspace(id)
    for key, index in pairs(blocks) do
        if key:match("^name:") and index == math.floor(id / WORKSPACE_BLOCK) then
            return true
        end
    end
    return false
end

-- Moves the windows of a workspace into another one, the emptied workspace
-- disappears by itself once it is not shown any more.
local function merge_workspace(ws, target)
    local active = ws.monitor and ws.monitor.active_workspace
    if active and active.id == ws.id then
        show_workspace(target)
    end
    for _, window in ipairs(hl.get_windows() or {}) do
        if window.workspace and window.workspace.id == ws.id then
            hl.dispatch(hl.dsp.window.move({
                workspace = target,
                window = "address:" .. window.address,
                follow = false,
            }))
        end
    end
end

-- Puts the workspaces back in order after a monitor reconnects (a monitor that
-- turns off during suspend is unplugged and replugged as far as Hyprland is
-- concerned): Hyprland moves its workspaces to the remaining monitor and, if the
-- default workspace is taken, hands it a fresh id like 10, which has no rule
-- (so no custom layout) and the wrong name.
local function repair_workspaces()
    local connected = {}
    for _, monitor in ipairs(hl.get_monitors()) do
        connected[monitor.name] = true
    end
    local used = {}
    for _, ws in ipairs(hl.get_workspaces()) do
        used[ws.id] = true
    end

    for _, ws in ipairs(hl.get_workspaces()) do
        local on = ws.monitor and ws.monitor.name
        if not ws.special and ws.id > 0 and on then
            local owner, slot = owner_of(ws.id)
            if owner == nil then
                -- stray id: the first free slot of the monitor it is on
                for s = 1, WORKSPACES_PER_MONITOR do
                    local id = workspace_id(on, s)
                    if not used[id] then
                        used[id] = true
                        hl.dispatch(hl.dsp.workspace.change_id({ workspace = ws.id, id = id }))
                        hl.dispatch(hl.dsp.workspace.rename({ workspace = id, name = tostring(s) }))
                        break
                    end
                end
            elseif owner == "" and is_virtual_workspace(ws.id) then
                -- left over from a virtual monitor (end of a stream): it would be
                -- a second "1" here, so its windows join this monitor's own slot
                merge_workspace(ws, workspace_id(on, slot))
            else
                -- back to its own monitor, if that one is connected
                if owner ~= on and connected[owner] then
                    hl.dispatch(hl.dsp.workspace.move({ workspace = ws.id, monitor = owner }))
                end
                if ws.name ~= tostring(slot) then
                    hl.dispatch(hl.dsp.workspace.rename({ workspace = ws.id, name = tostring(slot) }))
                end
            end
        end
    end
end

-- Rules for every monitor seen before, connected or not: at boot this file runs
-- before any monitor exists, and Hyprland picks a monitor's first workspace
-- before "monitor.added" fires. Without a rule by then the second monitor
-- starts on a stray id (10).
for key in pairs(blocks) do
    create_workspaces(key)
end
-- ...for connected ones that are new...
for _, monitor in ipairs(connected_monitors()) do
    if not rules[key_of(monitor)] then
        create_workspaces(key_of(monitor))
    end
end

-- one repair at a time, after Hyprland has finished placing workspaces
local repair_pending = false
local function schedule_repair(delay)
    if repair_pending then
        return
    end
    repair_pending = true
    hl.timer(function()
        repair_pending = false
        repair_workspaces()
    end, { timeout = delay, type = "oneshot" })
end

-- ...and for anything hotplugged later
hl.on("monitor.added", function(monitor)
    if not rules[key_of(monitor)] then
        create_workspaces(key_of(monitor))
    end
    schedule_repair(1500)
end)

-- a virtual monitor does not come back for its workspaces like a real one does
hl.on("monitor.removed", function(monitor)
    if monitor and blocks["name:" .. monitor.name] then
        schedule_repair(500)
    end
end)

-- a workspace with a stray id (e.g. 10, given to a monitor that was never
-- connected before) is fixed as soon as it appears, whenever that is
hl.on("workspace.created", function(ws)
    local id = ws and ws.id
    if id == nil or (id > 0 and not ws.special and owner_of(id) == nil) then
        schedule_repair(50)
    end
end)

-- Shows a workspace on its monitor without moving the keyboard focus or the
-- cursor there (used by the bar's workspace indicator through
-- `hyprctl eval 'show_workspace(12)'`). On the focused monitor it is a plain switch.
function show_workspace(id)
    local window = hl.get_active_window()
    local monitor = hl.get_active_monitor()
    local cursor = hl.get_cursor_pos()

    hl.dispatch(hl.dsp.focus({ workspace = id }))
    -- the workspace opened on the monitor that already had the focus: nothing to restore
    local now = hl.get_active_monitor()
    if not monitor or not now or now.name == monitor.name then
        return
    end

    -- the focus goes back to the window that had it, or to its monitor if it had none
    if window then
        hl.dispatch(hl.dsp.focus({ window = "address:" .. window.address }))
    else
        hl.dispatch(hl.dsp.focus({ monitor = monitor.name }))
    end
    if cursor then
        hl.dispatch(hl.dsp.cursor.move({ x = cursor.x, y = cursor.y }))
    end
end

-- Layout panel in the bar (ags/modules/Layouts), connector names are only
-- used to talk to the bar, everything is stored by description:
--   hyprctl eval "set_monitor_layout('DP-3', 'lua:6_zones')"
--   hyprctl eval "set_main_monitor('DP-3')"
--   hyprctl repl "return main_monitor()"      -> "<output>"
--   hyprctl repl "return monitor_layouts()"   -> "choices|<layout>,...;main|<output>;<output>|<layout>;..."
function set_monitor_layout(monitor_name, layout)
    if not is_choice(layout) then
        return false
    end
    for _, monitor in ipairs(connected_monitors()) do
        if monitor.name == monitor_name then
            picked_layouts[key_of(monitor)] = layout
            save_state()
            create_workspaces(key_of(monitor))
            return true
        end
    end
    return false
end

function set_main_monitor(monitor_name)
    local description = description_of(monitor_name)
    if not description then
        return false
    end
    main_description = description
    save_state()
    return true
end

-- global for the bar, main_monitor in the module table is the monitor object
function main_monitor_name()
    local monitor = main_monitor()
    return monitor and monitor.name or ""
end

function monitor_layouts()
    local parts = { "choices|" .. table.concat(LAYOUT_CHOICES, ","), "main|" .. main_monitor_name() }
    for _, monitor in ipairs(connected_monitors()) do
        parts[#parts + 1] = monitor.name .. "|" .. layout_of(key_of(monitor))
    end
    return table.concat(parts, ";")
end

-- workspace id for a slot on the focused monitor
local function active_workspace_id(slot)
    local monitor = hl.get_active_monitor()
    if not monitor then
        return nil
    end
    return workspace_id(monitor.name, slot)
end

local function center_cursor(monitor)
    hl.dispatch(hl.dsp.cursor.move({
        x = monitor.x + monitor.width / monitor.scale / 2,
        y = monitor.y + monitor.height / monitor.scale / 2,
    }))
end

-- Focuses the nth monitor, counted from left to right. The cursor comes along:
-- left behind, the next mouse movement would make its monitor the active one again.
local function focus_monitor(n)
    local monitors = connected_monitors()
    table.sort(monitors, function(a, b)
        if a.x ~= b.x then
            return a.x < b.x
        end
        return a.y < b.y
    end)
    local target = monitors[n]
    local current = hl.get_active_monitor()
    if not target or (current and current.name == target.name) then
        return
    end
    hl.dispatch(hl.dsp.focus({ monitor = target.name }))
    center_cursor(target)
end

-- Focuses the window in a direction, or the next monitor there. On an empty
-- workspace no window holds the focus, so the cursor has to come along (see above).
local function focus_direction(direction)
    local before = hl.get_active_monitor()
    hl.dispatch(hl.dsp.focus({ direction = direction }))
    local now = hl.get_active_monitor()
    if before and now and now.name ~= before.name and not hl.get_active_window() then
        center_cursor(now)
    end
end

return {
    focus_monitor = focus_monitor,
    focus_direction = focus_direction,
    workspaces_per_monitor = WORKSPACES_PER_MONITOR,
    workspace_id = workspace_id,
    active_workspace_id = active_workspace_id,
    repair_workspaces = repair_workspaces,
    main_monitor = main_monitor,
}
