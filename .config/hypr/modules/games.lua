-- Steam games: always open on, and stay on, a screen
--
-- Games run through Xwayland, which places the monitors differently than
-- Hyprland does. A game that centers itself on "its" monitor (Cyberpunk does so
-- after every changed video setting) can end up beside all screens.

local monitors = require("modules.monitors")

local GAME_CLASS = "^steam_app_%d+$"
local CHECK_INTERVAL = 500 -- ms, only runs while a game window is open

-- virtual monitor for Steam Remote Play, see scripts/stream-display.sh
local STREAM_MONITOR = "STREAM"

-- X11 programs open on the primary monitor: make it the main monitor, or the
-- virtual one while a game is streamed
local function set_x11_primary()
	local main = hl.get_monitor(STREAM_MONITOR) or monitors.main_monitor()
	if main then
		hl.dispatch(hl.dsp.exec_cmd("xrandr --output '" .. main.name .. "' --primary"))
	end
end

hl.on("hyprland.start", function()
	set_x11_primary()
	hl.dispatch(hl.dsp.exec_cmd("~/.config/hypr/scripts/stream-display.sh"))
end)
hl.on("monitor.layout_changed", set_x11_primary)

local function is_game(window)
	return window and window.class and window.class:match(GAME_CLASS) ~= nil
end

-- is the middle of the window on any monitor?
local function is_on_screen(window)
	local x = window.at.x + window.size.x / 2
	local y = window.at.y + window.size.y / 2
	for _, monitor in ipairs(hl.get_monitors() or {}) do
		local width = monitor.width / monitor.scale
		local height = monitor.height / monitor.scale
		if x >= monitor.x and x < monitor.x + width and y >= monitor.y and y < monitor.y + height then
			return true
		end
	end
	return false
end

local watcher = nil

-- there is no event for a moved window, so look at the games regularly
local function check_games()
	local found = false
	for _, window in ipairs(hl.get_windows() or {}) do
		if is_game(window) then
			found = true
			if window.floating and (window.fullscreen or 0) == 0 and not is_on_screen(window) then
				hl.dispatch(hl.dsp.window.center({ window = "address:" .. window.address }))
			end
		end
	end
	if not found and watcher then
		watcher:set_enabled(false)
		watcher = nil
	end
end

local function watch_games()
	if not watcher then
		watcher = hl.timer(check_games, { timeout = CHECK_INTERVAL, type = "repeat" })
	end
end

hl.on("window.open", function(window)
	if is_game(window) then
		watch_games()
	end
end)

-- after a config reload a game may already be running
watch_games()
