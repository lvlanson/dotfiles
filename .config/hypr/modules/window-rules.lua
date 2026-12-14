hl.window_rule({
	match = { fullscreen = 1 },
	opacity = "1.0 override 1.0 override 1.0 override",
})
hl.window_rule({
	match = { class = "^vivaldi*" },
	suppress_event = "maximize",
})
--=======================================================================--
--====== HANDLING WINDOWS GOING FULLSCREEN AND RETURNING MAXIMIZED ======--
--== If a window goes fullscreen it should return to its initial state ==--
--=======================================================================--

-- fullscreen values: 0 tiled, 1 maximized, 2 fullscreen, 3 maximized + fullscreen
-- A change can arrive as several events (maximized -> fullscreen first reports
-- an un-maximize), so the window is looked at once it has settled.
local settled = {}           -- last settled state per window
local before_fullscreen = {} -- the state a window had before it went fullscreen
local pending = {}

local function is_fullscreen(state)
	return state == 2 or state == 3
end

local function check(address)
	pending[address] = nil
	local w = hl.get_window("address:" .. address)
	if not w then
		return
	end
	local current = w.fullscreen
	local previous = settled[address] or 0
	if is_fullscreen(current) and not is_fullscreen(previous) then
		before_fullscreen[address] = previous
	elseif not is_fullscreen(current) and is_fullscreen(previous) then
		-- left fullscreen: back to the state from before (maximized stays maximized)
		local restore = before_fullscreen[address]
		before_fullscreen[address] = nil
		if restore and restore ~= current then
			hl.dispatch(hl.dsp.window.fullscreen_state({ internal = restore, client = restore, window = w }))
			current = restore
		end
	end
	settled[address] = current
end

hl.on("window.fullscreen", function(w)
	local address = w.address
	if not pending[address] then
		pending[address] = true
		hl.timer(function()
			check(address)
		end, { timeout = 60, type = "oneshot" })
	end
end)

hl.on("window.close", function(w)
	settled[w.address] = nil
	before_fullscreen[w.address] = nil
end)

function notify(text)
	hl.notification.create({ text = text, duration = 2000, icon = "OK" })
end
