hl.window_rule({
	match = { fullscreen = 1 },
	opacity = "1.0 override 1.0 override 1.0 override",
})
hl.window_rule({
	match = { title = "Gradia" },
	center = true,
	float = true,
})
hl.window_rule({
	match = { class = "^vivaldi*" },
	suppress_event = "maximize",
})
--=======================================================================--
--====== HANDLING WINDOWS GOING FULLSCREEN AND RETURNING MAXIMIZED ======--
--== If a window goes fullscreen it should return to its initial state ==--
--=======================================================================--

local windows_fullscreen = {}

hl.on("window.fullscreen", function(w)
	-- if NEW STATE after leaving fullscreen is NON-FULLSCREEN, then write OLD STATE
	if w.fullscreen ~= 2 and w.fullscreen ~= 3 then
		hl.dispatch(hl.dsp.window.fullscreen_state({ internal = 0, client = 0, window = w }))
	end
end)

-- tracking window fullscreen states
hl.on("window.update_rules", function(w)
	-- only save fullscreen states which are NON-FULLSCREEN
	-- 0 tiling
	-- 1 maximized
	-- 2 fullscreen
	-- 3 maximized-fullscreen
	if w.fullscreen ~= 2 and w.fullscreen ~= 3 then
		windows_fullscreen[w.address] = w.fullscreen
	end
end)

hl.on("window.close", function(w)
	windows_fullscreen[w.address] = nil
end)

function notify(text)
	hl.notification.create({ text = text, duration = 2000, icon = "OK" })
end
