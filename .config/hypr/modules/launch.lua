-- Starting apps from the keyboard (keybinds.lua) and the launcher (walker).
--
-- An app that runs only once (Nautilus, Discord, Obsidian, ...) doesn't open a
-- second window: it asks Hyprland to activate the one it has. Hyprland only
-- marks that window as urgent, so with the window on another workspace nothing
-- seems to happen. Here it comes to the workspace the key was pressed on.
--
-- Only for a moment after a key was pressed: a chat app that asks for attention
-- on its own (a new message) stays where it is.
local WAIT_MS = 4000

-- the workspace the last key was pressed on, nil once the time is over
local target = nil
local generation = 0

hl.on("window.urgent", function(w)
	if not target or not w then
		return
	end
	local id = target
	target = nil
	if w.workspace and w.workspace.id ~= id then
		hl.dispatch(hl.dsp.window.move({ workspace = id, window = w, follow = false }))
	end
	hl.dispatch(hl.dsp.focus({ window = w }))
end)

local M = {}

-- remember this workspace for a moment
local function arm()
	local workspace = hl.get_active_workspace()
	target = workspace and workspace.id or nil
	generation = generation + 1
	local mine = generation
	hl.timer(function()
		if mine == generation then
			target = nil
		end
	end, { timeout = WAIT_MS, type = "oneshot" })
end

-- a bind action that starts an app, or fetches its window
function M.app(command)
	return function()
		arm()
		hl.dispatch(hl.dsp.exec_cmd(command))
	end
end

-- the same for apps picked in the launcher: it closes when one is picked
hl.on("layer.closed", function(layer)
	if layer and layer.namespace == "walker" then
		arm()
	end
end)

-- for testing: `hyprctl eval 'launch_app("nautilus")'`
function launch_app(command)
	M.app(command)()
end

return M
