-- Monitors and their workspaces
--
-- Every monitor owns WORKSPACES_PER_MONITOR workspaces, named 1 .. 9 on each
-- monitor. The keys 1-9 select a "slot" on the focused monitor. Hyprland needs
-- unique workspace ids, so the id behind a name is derived from the monitor's
-- position in MONITOR_ORDER (stable across reboots and replugs, unlike monitor
-- ids, which follow the connection order):
--   HDMI-A-1 -> names 1 .. 9, ids  1 .. 9
--   DP-3     -> names 1 .. 9, ids 11 .. 19
--   a monitor not listed below gets the next block of ids (21 .. 29, ...)

local WORKSPACES_PER_MONITOR = 9
-- the block size, 10 keeps the ids readable: the last digit is the slot
local WORKSPACE_BLOCK = 10

-- geometry and layout for each output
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

-- decides which block of workspace ids a monitor gets
local MONITOR_ORDER = { "HDMI-A-1", "DP-3" }

-- used for any monitor you plug in that has no entry above
local DEFAULT_LAYOUT = "lua:split_33_67"

for output, cfg in pairs(monitor_setup) do
    hl.monitor({
        output = output,
        mode = cfg.mode,
        position = cfg.position,
        scale = cfg.scale,
    })
end

-- block index per monitor name, unknown monitors are appended on first sight
local monitor_index = {}
for i, name in ipairs(MONITOR_ORDER) do
    monitor_index[name] = i - 1
end

local function index_of(monitor_name)
    if monitor_index[monitor_name] == nil then
        local next_index = 0
        for _, index in pairs(monitor_index) do
            next_index = math.max(next_index, index + 1)
        end
        monitor_index[monitor_name] = next_index
    end
    return monitor_index[monitor_name]
end

-- workspace id for slot (1 .. WORKSPACES_PER_MONITOR) on the given monitor
local function workspace_id(monitor_name, slot)
    return index_of(monitor_name) * WORKSPACE_BLOCK + slot
end

local function create_workspaces(monitor)
    local cfg = monitor_setup[monitor.name]
    local layout = (cfg and cfg.layout) or DEFAULT_LAYOUT

    for slot = 1, WORKSPACES_PER_MONITOR do
        hl.workspace_rule({
            workspace = tostring(workspace_id(monitor.name, slot)),
            monitor = monitor.name,
            layout = layout,
            default = (slot == 1),
            -- every monitor shows its own 1 .. 9, the ids behind them stay unique
            default_name = tostring(slot),
        })
    end
end

-- monitor name and slot behind a workspace id, nil for ids outside the blocks (e.g. 10)
local function owner_of(id)
    local slot = id % WORKSPACE_BLOCK
    if slot < 1 or slot > WORKSPACES_PER_MONITOR then
        return nil
    end
    local index = (id - slot) / WORKSPACE_BLOCK
    for name, i in pairs(monitor_index) do
        if i == index then
            return name, slot
        end
    end
    return nil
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

-- rules for every monitor currently connected...
for _, monitor in ipairs(hl.get_monitors()) do
    create_workspaces(monitor)
end

-- ...and for anything hotplugged later; the repair waits until Hyprland has
-- finished placing workspaces on the new monitor
local repair_pending = false
hl.on("monitor.added", function(monitor)
    create_workspaces(monitor)
    if not repair_pending then
        repair_pending = true
        hl.timer(function()
            repair_pending = false
            repair_workspaces()
        end, { timeout = 1500, type = "oneshot" })
    end
end)

-- workspace id for a slot on the focused monitor
local function active_workspace_id(slot)
    local monitor = hl.get_active_monitor()
    if not monitor then
        return nil
    end
    return workspace_id(monitor.name, slot)
end

return {
    workspaces_per_monitor = WORKSPACES_PER_MONITOR,
    workspace_id = workspace_id,
    active_workspace_id = active_workspace_id,
    repair_workspaces = repair_workspaces,
}
